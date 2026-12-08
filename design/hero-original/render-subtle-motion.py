"""Cinemagraph treatment of the approved artwork; no image regeneration."""
from pathlib import Path
import math
import subprocess
import numpy as np
from PIL import Image
import imageio_ffmpeg

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(__file__).resolve().parent
OUT = ROOT / 'assets/editorial/hero-motion'
OUT.mkdir(parents=True, exist_ok=True)
W, H, FPS, SECONDS = 1280, 720, 25, 12
ENCODER = imageio_ffmpeg.get_ffmpeg_exe()
LIGHTS = {
    'proposal': [(0.35,0.74),(0.39,0.61),(0.43,0.57),(0.72,0.51),(0.81,0.57)],
    'traditional': [(0.36,0.39),(0.31,0.45),(0.42,0.16),(0.67,0.06)],
    'wedding': [(0.37,0.72),(0.42,0.68),(0.42,0.56),(0.63,0.04)],
    'honeymoon': [(0.48,0.66),(0.31,0.82),(0.92,0.06)]
}

def smooth(a, b, value):
    v = np.clip((value-a)/(b-a),0,1)
    return v*v*(3-2*v)

def displacement(x, y, time, scene):
    nx, ny = x/W, y/H
    depth = smooth(.38,.72,nx)
    dx = np.sin(time*.48)*(1.5+3.5*(1-depth))
    dy = np.cos(time*.37)*(.45+1.0*(1-depth))
    # A subpixel torso rise: face regions remain outside this field.
    torso = np.exp(-((nx-.75)/.22)**2)*smooth(.48,.65,ny)*(1-smooth(.87,1,ny))
    dy = dy + .75*np.sin(time*1.55)*torso
    if scene == 'honeymoon':
        # Water only, feathering out before the couple and foreground furniture.
        water = (1-smooth(.32,.47,nx))*smooth(.39,.49,ny)*(1-smooth(.77,.90,ny))
        dx += water*(2.1*np.sin(ny*65-time*2.0)+.7*np.sin(ny*117+time*1.2))
        dy += water*.65*np.sin(nx*45+ny*24-time*1.6)
    return x+16+dx, y+9+dy

def mesh_at(time, scene):
    mapped_x,mapped_y=displacement(GRID_X,GRID_Y,time,scene)
    mesh=[]
    for row,top in enumerate(range(0,H,40)):
        for column,left in enumerate(range(0,W,40)):
            right,bottom=min(W,left+40),min(H,top+40)
            points=[]
            for r,c in [(row,column),(row+1,column),(row+1,column+1),(row,column+1)]:
                points.extend((float(mapped_x[r,c]),float(mapped_y[r,c])))
            mesh.append(((left,top,right,bottom),tuple(points)))
    return mesh

yy,xx=np.mgrid[0:H,0:W]
GRID_X,GRID_Y=np.meshgrid(np.arange(0,W+1,40),np.arange(0,H+1,40))
for scene, lights in LIGHTS.items():
    image=Image.open(SOURCE/f'{scene}.png').convert('RGB').resize((W+32,H+18),Image.Resampling.LANCZOS)
    # Broad existing candle highlights breathe gently; no added particles or objects.
    glow=np.zeros((H,W),dtype=np.float32)
    for lx,ly in lights:
        glow+=np.exp(-(((xx-lx*W)/60)**2+((yy-ly*H)/65)**2)).astype(np.float32)
    glow=np.minimum(glow,1)[...,None]
    command=[ENCODER,'-hide_banner','-loglevel','error','-f','rawvideo','-pixel_format','rgb24',
             '-video_size',f'{W}x{H}','-framerate',str(FPS),'-i','pipe:0','-an','-c:v','libx264',
             '-preset','fast','-crf','24','-pix_fmt','yuv420p','-movflags','+faststart','-y',str(OUT/f'{scene}.mp4')]
    process=subprocess.Popen(command,stdin=subprocess.PIPE)
    try:
        for number in range(FPS*SECONDS):
            t=number/FPS
            frame=image.transform((W,H),Image.Transform.MESH,mesh_at(t,scene),Image.Resampling.BICUBIC)
            pixels=np.asarray(frame,dtype=np.float32)
            flicker=.035*math.sin(t*5.7)+.018*math.sin(t*9.3+.8)
            pixels*=1+glow*flicker
            fade=min(1,t/.4,max(0,(SECONDS-t)/.4))
            if fade<1:pixels*=fade
            process.stdin.write(np.clip(pixels,0,255).astype(np.uint8).tobytes())
    finally:
        process.stdin.close()
    if process.wait()!=0:raise RuntimeError(f'Encoding failed: {scene}')
    subprocess.run([ENCODER,'-hide_banner','-loglevel','error','-ss','3','-i',str(OUT/f'{scene}.mp4'),
                    '-frames:v','1','-q:v','2','-y',str(OUT/f'{scene}.jpg')],check=True)
    print(f'{scene}: depth drift, subpixel breathing, candle shimmer'+(', water ripples' if scene=='honeymoon' else ''),flush=True)
