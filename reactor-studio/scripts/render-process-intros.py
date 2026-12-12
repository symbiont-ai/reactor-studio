"""Render the two offline process films with Pillow, FFmpeg and their recorded scene WAVs.

    python scripts/render-process-intros.py distek
    python scripts/render-process-intros.py cytiva

Audio input defaults to .sites-runtime/process-intros/{device}/01.wav ... 04.wav.
Adjacent JSON files contain sentence timings relative to each recording.
"""
import argparse
import json
import math
import os
import shutil
import subprocess
import tempfile
import textwrap
import wave
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
MEDIA = ROOT / "public/media/intros"
SIZE = (1280, 720)
FPS = 18
CREAM, INK, MUTED = "#f7f4ec", "#153a39", "#496565"
BOARD, GRID = "#103636", "#1a4141"
WHITE, SUBTLE = "#f5f2df", "#b9cfca"
MINT, TEAL, WATER = "#95e2bc", "#58a791", "#246761"
GOLD, LIGHT_GOLD, CORAL = "#f1b867", "#ffe1a3", "#ffa68e"
DEVICES = {"distek": "Distek BIOne 1250", "cytiva": "Cytiva Xcellerex XDR-10"}
MODES = {"distek": "Fed-batch", "cytiva": "Perfusion"}


@lru_cache(maxsize=None)
def font(size, style):
    names = {"serif": ("georgia.ttf", "DejaVuSerif.ttf"),
             "bold": ("segoeuib.ttf", "DejaVuSans-Bold.ttf"),
             "sans": ("segoeui.ttf", "DejaVuSans.ttf")}
    for name in names[style]:
        for path in (Path(os.environ.get("WINDIR", "")) / "Fonts" / name, name):
            try:
                return ImageFont.truetype(str(path), size)
            except OSError:
                continue
    raise RuntimeError("Install Segoe UI / Georgia or the DejaVu fonts to render captions.")


def label(d, x, y, value, size=25, color=WHITE, style="sans", anchor="mm"):
    d.text((x, y), value, anchor=anchor, font=font(size, style), fill=color, stroke_width=0)


def line(d, points, color, width=3):
    d.line(points, fill=color, width=width, joint="curve")


def circle(d, x, y, r, fill, edge=None, width=2):
    d.ellipse((x-r, y-r, x+r, y+r), fill=fill, outline=edge, width=width)


def along(points, fraction):
    segments = [math.dist(a, b) for a, b in zip(points, points[1:])]
    distance = sum(segments) * min(1, max(0, fraction))
    for (a, b), length in zip(zip(points, points[1:]), segments):
        if distance <= length and length:
            f = distance / length
            return a[0] + f * (b[0]-a[0]), a[1] + f * (b[1]-a[1])
        distance -= length
    return points[-1]


def cell(d, x, y, r=12):
    circle(d, x, y, r, "#467d71", MINT, max(2, int(r/8)))
    circle(d, x-0.12*r, y+0.04*r, r*0.38, "#234e4d", "#6fae97")
    if r >= 12:
        circle(d, x+0.43*r, y-0.24*r, r*0.10, MINT)


def protein(d, x, y, r=9):
    pts = [(x-0.7*r,y+0.3*r),(x-0.38*r,y-0.5*r),(x+0.20*r,y+0.32*r),(x+0.7*r,y-0.24*r)]
    line(d, pts, GOLD, max(2, round(r*0.44)))
    for (a,b) in pts:
        circle(d,a,b,max(1.6,r*0.26),LIGHT_GOLD)


def antibody(d, x, y, r=12):
    w = max(2, int(r*0.25))
    line(d, [(x,y+r*0.8),(x,y),(x-0.71*r,y-0.72*r)], GOLD, w)
    line(d, [(x,y),(x+0.71*r,y-0.72*r)], GOLD, w)
    for sign in (-1, 1):
        line(d, [(x+sign*0.57*r,y-0.57*r),(x+sign*0.76*r,y-0.77*r)], LIGHT_GOLD, w)


def tubing(d, points, t, kinds=("fluid",), cycle=4.7, count=4):
    line(d, points, "#638d86", 8)
    line(d, points, "#284f4c", 4)
    for i in range(count):
        x, y = along(points, (t/cycle+i/count) % 1)
        kind = kinds[i % len(kinds)]
        if kind == "cell":
            cell(d,x,y,9)
        elif kind == "antibody":
            antibody(d,x,y,10)
        elif kind == "protein":
            protein(d,x,y,10)
        else:
            circle(d,x,y,3.5,"#b7e5d9")


def leader(d, points):
    line(d, points, "#809c95", 2)
    circle(d,*points[0],3,WHITE)


def frame_base(device, index, heading):
    img = Image.new("RGB", SIZE, CREAM)
    d = ImageDraw.Draw(img)
    ring = [(62,29),(77,37),(77,53),(62,61),(47,53),(47,37),(62,29)]
    line(d,ring,INK,3)
    d.polygon([(62,31),(74,38),(62,45),(50,38)],fill=TEAL)
    line(d,[(62,46),(62,58)],INK,2)
    label(d,92,43,"Reactor Studio",26,INK,"bold","lm")
    label(d,1230,43,DEVICES[device]+"   /   "+MODES[device],23,MUTED,"sans","rm")
    line(d,[(49,78),(1231,78)],"#c9d1c7",2)
    label(d,54,121,heading,47,INK,"serif","lm")
    d.rounded_rectangle((44,164,1236,641),radius=25,fill=BOARD)
    for x in range(76,1212,32):
        for y in range(188,625,32):
            circle(d,x,y,1,GRID)
    label(d,54,679,"Process schematic",21,MUTED,"sans","lm")
    for s in range(4):
        x=1086+38*s
        d.rounded_rectangle((x,674,x+28,680),radius=3,fill=INK if s==index else "#bac8c0")
    return img


def tube(d,x,y,w=62,h=118,level=0.52,antibodies=False,plain=False):
    d.rounded_rectangle((x-w/2,y,x+w/2,y+h),radius=int(w*0.18),fill="#174442",outline=SUBTLE,width=3)
    top=y+h*(1-level)
    d.rounded_rectangle((x-w/2+4,top,x+w/2-4,y+h-4),radius=int(w*0.12),fill=WATER)
    line(d,[(x-w/2+4,top),(x+w/2-4,top)],MINT,2)
    d.rounded_rectangle((x-w/2-3,y-8,x+w/2+3,y+8),radius=4,fill="#879e97")
    if not plain and level > 0.23:
        shape = antibody if antibodies else protein
        for i in range(3):
            shape(d,x+(i-1)*w*0.19,top+(h+y-top)*(0.39+i%2*0.26),w*0.12)


def vessel(d, x, y, scale, t, bag=False, level=.64):
    """Centered stirred culture vessel; the headplate is at y and the base at y+220s."""
    s=scale
    def pt(a,b): return (x+a*s, y+b*s)
    def box(a,b,c,e): return (*pt(a,b),*pt(c,e))
    def seg(points,color,width): line(d,[pt(*p) for p in points],color,max(1,int(width*s)))
    if bag:
        d.rounded_rectangle(box(-106,48,106,218),radius=int(12*s),fill="#2b4c4b",outline="#83928a",width=3)
        poly=[pt(-83,13),pt(-93,43),pt(-88,173),pt(-66,198),pt(68,198),pt(87,174),pt(94,43),pt(72,13)]
        d.polygon(poly,fill="#1c4846")
    else:
        d.rounded_rectangle(box(-87,9,87,200),radius=int(45*s),fill="#184744")
    top=187-(149*level)
    if bag:
        liquid=[pt(-87,top),pt(87,top),pt(83,171),pt(66,193),pt(-65,193),pt(-84,169)]
    else:
        liquid=[pt(-82,top),pt(82,top),pt(82,156),pt(76,175),pt(60,188),pt(39,194),pt(-41,194),pt(-62,187),pt(-76,172),pt(-82,153)]
    d.polygon(liquid,fill=WATER)
    seg([(-81,top),(81,top)],"#7fc4b3",3)
    for i,(a,b) in enumerate([(-55,.35),(-61,.75),(29,.34),(39,.73),(64,.52),(-23,.62),(10,.80),(-40,.16),(17,.49)]):
        px,py=pt(a+3.8*math.sin(.8*t+i),top+(190-top)*b+2*math.cos(t*.75+i))
        if i%3==0:
            cell(d,px,py,6.8*s)
        else:
            (antibody if bag else protein)(d,px,py,6.5*s)
    # Rotating impeller and containment geometry identify the two different systems.
    extent=13+21*(1+math.sin(t*2.7))*.5
    if bag:
        # The XDR-10 impeller is driven magnetically from below the disposable bag.
        seg([(-extent,173),(0,180),(extent,170)],"#d5d5bd",5)
        seg([(0,180),(0,193)],"#ced0bc",5)
        d.rounded_rectangle(box(-21,200,21,216),radius=3,fill="#a9b1a4")
        line(d,poly+[poly[0]],"#bbd1c3",max(2,int(3*s)))
        seg([(-75,23),(-57,42),(-69,62)],"#678e82",2)
        seg([(73,24),(60,43),(72,60)],"#678e82",2)
        for side in (-1,1):
            seg([(side*106,61),(side*106,209),(side*117,210)],"#b0aaa0",5)
        seg([(-102,218),(102,218)],"#91a099",6)
    else:
        seg([(0,0),(0,162)],"#b5bab0",4)
        seg([(-extent,153),(0,159),(extent,150)],"#d5d5bd",5)
        d.rounded_rectangle(box(-87,9,87,200),radius=int(45*s),outline="#c4dad0",width=max(2,int(3*s)))
        for side in (-1,1):
            seg([(side*96,0),(side*96,204),(side*107,207)],"#98a79d",5)
        seg([(35,5),(40,101)],"#a1c4ad",4)
        d.rounded_rectangle(box(-97,-3,97,12),radius=int(6*s),fill="#97a69d",outline="#c9cdc0",width=2)
        d.rounded_rectangle(box(-17,-30,17,-2),radius=max(1,int(5*s)),fill="#b7b7a6")
        seg([(-10,-21),(10,-21)],"#677e76",3)
    for a in (-46,44):
        d.rounded_rectangle(box(a-7,-10,a+7,4),radius=2,fill="#a9b4a6")


def receiver(d,x,y,w,h,t,level,antibodies=False,cells=False):
    fascia=[(x-w*.32,y),(x+w*.32,y),(x+w*.5,y+h*.16),(x+w*.5,y+h*.83),(x+w*.36,y+h),(x-w*.35,y+h),(x-w*.5,y+h*.82),(x-w*.5,y+h*.16)]
    d.polygon(fascia,fill="#1a4948")
    top=y+h*(1-level)
    liquid=[(x-w*.47,top),(x+w*.47,top),(x+w*.47,y+h*.81),(x+w*.33,y+h*.97),(x-w*.32,y+h*.97),(x-w*.47,y+h*.8)]
    d.polygon(liquid,fill=WATER)
    line(d,[(x-w*.46,top),(x+w*.46,top)],MINT,2)
    for i in range(9):
        px=x+(i%3-1)*w*.23+math.sin(t+i)*w*.018
        py=top+(y+h-top)*(.20+.24*(i//3))
        if cells and i%4==0: cell(d,px,py,w*.045)
        else: (antibody if antibodies else protein)(d,px,py,w*.049)
    line(d,fascia+[fascia[0]],SUBTLE,3)
    d.rectangle((x-9,y-11,x+9,y+2),fill="#99aaa1")


def reference(d,t,p):
    label(d,248,247,"Reference protein",29,WHITE,"bold")
    label(d,248,280,"A familiar sample",22,SUBTLE)
    tube(d,248,352,82,155)
    for y in (312,497):
        tubing(d,[(297,428),(457,428),(457,y),(568,y)],t,("protein",),6,3)
    for row,(y,title,reading) in enumerate([(312,"Lab A",.55),(497,"Lab B",.84)]):
        label(d,600,y-42,title,32,WHITE,"bold","lm")
        left,right=603,1140
        d.rounded_rectangle((left,y+3,right,y+17),radius=7,fill="#385c58")
        d.rectangle((left+.38*(right-left),y-1,left+.66*(right-left),y+21),fill="#548977")
        x=left+(right-left)*reading
        bar_width=(right-left)*reading*min(1,max(0,t/2.8-row*.15))
        if bar_width>0:
            line(d,[(left,y+10),(left+bar_width,y+10)],LIGHT_GOLD,3)
        d.polygon([(x-8,y-13),(x+8,y-13),(x,y-2)],fill=LIGHT_GOLD)
        label(d,left,y+53,"Expected range",22,SUBTLE,"sans","lm")
        line(d,[(left+169,y+53),(left+192,y+53),(left+218,y+26)],SUBTLE,2)


def producer(d,t,p):
    x,y=410,406
    cell(d,x,y,139)
    for i in range(8):
        a=i*math.tau/8+.16
        px,py=x+96*math.cos(a),y+97*math.sin(a)
        d.arc((px-14,py-8,px+14,py+8),15,250,fill="#90bfa0",width=3)
    # A simplified instruction strand inside the nucleus, with no molecular details or sequence.
    for phase in (0,math.pi):
        pts=[(x-39+i*1.52,y+5+9*math.sin(i*.18+phase)) for i in range(43)]
        line(d,pts,LIGHT_GOLD if not phase else GOLD,3)
    for i in range(6):
        f=(t*.098+i/6)%1
        px=493+f*545
        py=397+32*math.sin(f*5.0+i*.36)
        protein(d,px,py,13+f*10)
    label(d,393,226,"Producer cell",28,WHITE,"bold")
    leader(d,[(389,267),(389,246)])
    label(d,202,564,"Genetic instructions",23,SUBTLE)
    leader(d,[(376,452),(299,523),(208,523),(208,542)])
    label(d,896,518,"Released protein",30,WHITE,"bold")
    label(d,896,554,"In the surrounding liquid",22,SUBTLE)


def fedbatch(d,t,p):
    tubing(d,[(216,343),(216,272),(562,272),(562,310)],t)
    tube(d,216,348,86,124,.64,plain=True)
    label(d,216,542,"Nutrient feed",26,WHITE,"bold")
    vessel(d,614,306,1.14,t)
    label(d,614,582,"2 L glass vessel",27,WHITE,"bold")
    wire=[(664,302),(664,247),(906,247),(906,359)]
    line(d,wire,"#82a7a0",3)
    for i in range(3):
        circle(d,*along(wire,(t*.13+i/3)%1),3.3,MINT)
    d.rounded_rectangle((906,315,1130,474),radius=15,fill="#47635e",outline="#a3b3a4",width=3)
    d.rounded_rectangle((919,326,1117,452),radius=9,fill="#193b3c")
    label(d,1018,350,"Temperature",21,SUBTLE)
    line(d,[(932+i*3.2,406+10*math.sin(i*.21+t*.6)+3*math.sin(i*.47)) for i in range(54)],MINT,4)
    label(d,1018,542,"BIOne controller",26,WHITE,"bold")


def batch_harvest(d,t,p,harvest_start=9.373):
    if t < harvest_start:
        vessel(d,240,314,.90,t)
        tubing(d,[(317,438),(419,438),(419,294),(554,294),(554,373)],t,("protein",),5,4)
        tube(d,554,376,57,105,.55)
        label(d,240,556,"Glass vessel",26,WHITE,"bold")
        label(d,554,556,"Small sample",25,WHITE,"bold")
        line(d,[(715,237),(715,577)],"#45605c",2)
        label(d,761,284,"Protein in the vessel",29,WHITE,"bold","lm")
        label(d,761,360,"Sample concentration",25,SUBTLE,"sans","lm")
        label(d,761,411,"×   Vessel volume",25,SUBTLE,"sans","lm")
        line(d,[(761,451),(1142,451)],"#6e9288",2)
        label(d,761,496,"Estimated protein amount",24,LIGHT_GOLD,"sans","lm")
        return
    transferred=min(1,(t-harvest_start)/7.0)
    vessel(d,240,314,.90,t,level=.68-.30*transferred)
    tubing(d,[(317,438),(420,438),(420,281),(563,281),(563,343)],t,("cell","protein","protein"),5.5,5)
    receiver(d,563,345,128,155,t,.25+transferred*.49,cells=True)
    label(d,240,556,"Glass vessel",26,WHITE,"bold")
    label(d,563,556,"Batch receiver",26,WHITE,"bold")
    line(d,[(745,237),(745,577)],"#45605c",2)
    label(d,800,268,"After harvest",30,WHITE,"bold","lm")
    for i,title in enumerate(["Separate the cells","Purify the protein","Characterize the reference"]):
        y=350+72*i
        if i < 2: line(d,[(817,y+15),(817,y+58)],"#6b8b80",2)
        circle(d,816,y,7,GOLD if p>.20*i else TEAL)
        label(d,845,y,title,23,WHITE,"sans","lm")


def recognition(d,t,p):
    label(d,325,233,"Target recognition",29,WHITE,"bold")
    x,y=302,426
    antibody(d,x,y,103)
    f=min(1,t/6)
    tx=x+104+(1-f)*79
    ty=y-108-(1-f)*45
    # An abstract target surface moving toward one binding tip.
    d.polygon([(tx-26,ty-14),(tx-6,ty-40),(tx+32,ty-41),(tx+49,ty-5),(tx+31,ty+25),(tx+3,ty+31),(tx-8,ty+17),(tx-1,ty+6),(tx-11,ty+3),(tx-17,ty+10)],fill="#558977",outline=MINT,width=3)
    label(d,322,558,"Antibody",24,SUBTLE)
    line(d,[(624,235),(624,576)],"#46635f",2)
    label(d,913,233,"One cell lineage",29,WHITE,"bold")
    cell(d,722,401,31)
    for i in (0,1,2):
        yy=326+i*77
        line(d,[(756,401),(804,401),(838,yy),(858,yy)],"#63857d",3)
        cell(d,892,yy,22)
        for j in range(3):
            antibody(d,968+j*46+math.sin(t*.9+j)*3,yy+math.sin(t*.7+j)*3,15)
    label(d,921,558,"Copies of one antibody",24,SUBTLE)


def bag_reactor(d,t,p):
    vessel(d,324,294,1.18,t,bag=True)
    label(d,324,582,"Stirred reactor bag",27,WHITE,"bold")
    tubing(d,[(437,454),(556,454),(556,397),(696,397)],t,("cell","antibody"),5.0,4)
    d.rounded_rectangle((697,269,1137,526),radius=52,fill="#1e5451",outline="#69a091",width=3)
    for idx,(x,y) in enumerate([(774,343),(849,460),(1051,365),(962,446)]):
        cell(d,x+5*math.sin(t*.8+idx),y+4*math.cos(t*.7+idx),22)
    for idx,(x,y) in enumerate([(843,355),(803,415),(929,352),(1010,451),(1090,411),(897,409)]):
        antibody(d,x+4*math.sin(t*.8+idx),y+3*math.cos(t*.7+idx),12)
    label(d,917,230,"Liquid leaving the reactor",28,WHITE,"bold")
    cell(d,776,577,11)
    label(d,798,575,"Cell",23,SUBTLE,"sans","lm")
    antibody(d,902,577,12)
    label(d,924,575,"Antibody",23,SUBTLE,"sans","lm")


def perfusion(d,t,p):
    tubing(d,[(148,365),(148,270),(354,270),(354,328)],t,cycle=4.5,count=3)
    tube(d,148,370,57,90,.62,plain=True)
    label(d,146,529,"Fresh",22,WHITE,"bold")
    label(d,146,555,"medium",22,WHITE,"bold")
    # Both the feed and return terminate in top ports. The filtrate ends at the bag inlet.
    tubing(d,[(469,455),(541,455),(541,429),(669,429)],t,("cell","antibody"),5.8,4)
    tubing(d,[(720,355),(720,248),(430,248),(430,328)],t,("cell",),7.0,4)
    tubing(d,[(776,429),(903,429),(903,305),(1036,305),(1036,350)],t,("antibody",),7.0,5)
    vessel(d,392,330,.86,t,bag=True)
    label(d,394,573,"Reactor",24,WHITE,"bold")
    d.rounded_rectangle((669,356,775,497),radius=20,fill="#2a6057",outline=SUBTLE,width=3)
    for i in range(5):
        line(d,[(689+i*10,374),(689+i*10,480)],"#93bc9f",3)
    cell(d,698,405+4*math.sin(t),10)
    antibody(d,753,433+3*math.cos(t),9)
    label(d,720,545,"External filter",24,WHITE,"bold")
    receiver(d,1036,350,132,156,t,.23+.57*p,antibodies=True)
    label(d,1036,554,"Harvest bag",24,WHITE,"bold")
    label(d,585,214,"Most cells return",22,MINT,"bold")
    label(d,1023,259,"Antibody in liquid",22,LIGHT_GOLD,"bold")
    for x,y,sign in ((565,248,-1),(854,429,1),(610,429,1)):
        d.polygon([(x+7*sign,y),(x-5*sign,y-6),(x-5*sign,y+6)],fill=MINT if sign < 0 else WHITE)


def pool_sample(d,t,p):
    receiver(d,255,280,160,203,t,.67,antibodies=True)
    tubing(d,[(334,413),(420,413),(420,296),(526,296),(526,363)],t,("antibody",),6.0,4)
    tube(d,526,372,52,109,.59,antibodies=True)
    label(d,254,548,"Mixed harvest bag",26,WHITE,"bold")
    label(d,524,548,"Small sample",25,WHITE,"bold")
    line(d,[(678,236),(678,569)],"#45605c",2)
    label(d,729,284,"Collected amount",29,WHITE,"bold","lm")
    label(d,729,360,"Sample concentration",25,SUBTLE,"sans","lm")
    label(d,729,411,"×   Bag volume",25,SUBTLE,"sans","lm")
    line(d,[(731,451),(1127,451)],"#6e9288",2)
    label(d,729,496,"Estimated antibody in the bag",24,LIGHT_GOLD,"sans","lm")


SCENES = {"distek": (reference, producer, fedbatch, batch_harvest),
          "cytiva": (recognition, bag_reactor, perfusion, pool_sample)}


def timestamp(seconds):
    total=round(seconds*1000)
    return f"{total//3600000:02}:{total//60000%60:02}:{total//1000%60:02}.{total%1000:03}"


def caption_entries(cue,start):
    # Preserve sentence alignment from the recorder; within long sentences use
    # short consecutive phrases so a narrow player can show each in two lines.
    remaining=cue["text"].split()
    groups=[]
    while len(" ".join(remaining))>65:
        characters=len(" ".join(remaining))
        target=characters/math.ceil(characters/65)
        candidates=[(abs(len(" ".join(remaining[:i]))-target)-
                     (6 if remaining[i-1].endswith((",", ".")) else 0),i)
                    for i in range(1,len(remaining)) if len(" ".join(remaining[:i]))<=65]
        _,cut=min(candidates)
        groups.append(" ".join(remaining[:cut]))
        remaining=remaining[cut:]
    groups.append(" ".join(remaining))
    weight=sum(len(group) for group in groups)
    cursor=0
    duration=cue["end"]-cue["start"]
    for group in groups:
        first=cue["start"]+cursor*duration/weight
        cursor+=len(group)
        last=cue["start"]+cursor*duration/weight
        yield timestamp(start+first)+" --> "+timestamp(start+last)
        lines=textwrap.wrap(group,width=37,break_long_words=False,break_on_hyphens=False)
        yield "\n".join(lines)
        yield ""


def read_audio(audio_dir, device, scenes, wav_out):
    cuts=[0]
    captions=["WEBVTT", ""]
    samples=0
    rate=None
    with wave.open(str(wav_out),"wb") as master:
        for i,scene in enumerate(scenes):
            stem=audio_dir/device/f"{i+1:02d}"
            with wave.open(str(stem.with_suffix(".wav")),"rb") as part:
                if rate is None:
                    rate=part.getframerate()
                    master.setparams(part.getparams())
                if (rate,master.getsampwidth(),master.getnchannels()) != (part.getframerate(),part.getsampwidth(),part.getnchannels()):
                    raise ValueError("Scene recording formats differ.")
                timings=json.loads(stem.with_suffix(".json").read_text(encoding="utf-8-sig"))
                start=samples/rate
                scene["startSeconds"]=round(cuts[-1]/FPS,3)
                for cue in timings["captions"]:
                    captions.extend(caption_entries(cue,start))
                master.writeframes(part.readframes(part.getnframes()))
                samples+=part.getnframes()
                cuts.append(round(samples*FPS/rate))
    return cuts,"\n".join(captions)+"\n"


def render(device, audio_dir):
    json_path=MEDIA/f"{device}-intro.json"
    data=json.loads(json_path.read_text(encoding="utf-8-sig"))
    with tempfile.TemporaryDirectory(prefix="reactor-intro-") as tmp:
        temp=Path(tmp)
        cuts,captions=read_audio(audio_dir,device,data["scenes"],temp/"master.wav")
        if device=="distek":
            final_timings=json.loads((audio_dir/device/"04.json").read_text(encoding="utf-8-sig"))
            harvest_start=next(cue["start"] for cue in final_timings["captions"] if cue["text"].startswith("At harvest"))
        commands=["ffmpeg","-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s","1280x720","-r",str(FPS),"-i","pipe:0","-i",str(temp/"master.wav"),"-c:v","libx264","-preset","veryfast","-threads","3","-crf","21","-g",str(2*FPS),"-pix_fmt","yuv420p","-c:a","aac","-b:a","110k","-ar","48000","-af","loudnorm=I=-17:TP=-1.5:LRA=7","-movflags","+faststart","-metadata","title="+data["title"],str(temp/"intro.mp4")]
        with subprocess.Popen(commands,stdin=subprocess.PIPE) as encoder:
            for i,scene in enumerate(data["scenes"]):
                count=cuts[i+1]-cuts[i]
                base=frame_base(device,i,scene["heading"])
                for n in range(count):
                    img=base.copy()
                    draw_scene=SCENES[device][i]
                    if draw_scene is batch_harvest:
                        draw_scene(ImageDraw.Draw(img),n/FPS,n/max(1,count-1),harvest_start=harvest_start)
                    else:
                        draw_scene(ImageDraw.Draw(img),n/FPS,n/max(1,count-1))
                    encoder.stdin.write(img.tobytes())
            encoder.stdin.close()
            if encoder.wait():
                raise RuntimeError("Movie encoding failed.")
        # Use the equipment scene for the poster. Its headline doubles as the film title.
        poster=frame_base(device,2,data["title"])
        SCENES[device][2](ImageDraw.Draw(poster),3.1,.55)
        poster.save(MEDIA/f"{device}-intro.jpg",quality=93,optimize=True)
        (MEDIA/f"{device}-intro.vtt").write_text(captions,encoding="utf-8")
        json_path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
        shutil.copyfile(temp/"intro.mp4",MEDIA/f"{device}-intro.mp4")
        print(f"{device}: {cuts[-1]/FPS:.2f} s, cuts at {[c/FPS for c in cuts]}",flush=True)


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("device",choices=tuple(SCENES))
    parser.add_argument("--audio-dir",type=Path,default=ROOT/".sites-runtime/process-intros")
    args=parser.parse_args()
    render(args.device,args.audio_dir)
