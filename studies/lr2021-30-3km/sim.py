from pathlib import Path
from math import ceil,log10,floor
from functools import lru_cache
import csv
import numpy as np
from scipy.special import expit
# Freeze the 96 PHY inputs from the original sweep instead of parsing a local PDF.
with Path(__file__).with_name('sensitivity.csv').open() as source:
 modes=list(csv.DictReader(source))
configs=[]
for mode in modes:
 band=mode['MHz']
 sub=band=='922.5'
 sf=int(mode['SF'])
 bw=float(mode['kHz']) if '.' in mode['kHz'] else int(mode['kHz'])
 sens=float(mode['rx_sens_dBm'])
 pre=12 if sf<=6 else 8
 ppm=sf>=11 and bw not in (500,1000) and not (sf==11 and bw==250)
 bits=max(0,8*(6+2)-4*sf+(8 if sf>=7 else 0))
 n=8+5*ceil(bits/(4*(sf-2*ppm)))
 air=(pre+4.25+2*(sf<=6)+n)*2**sf/bw
 tx=12.5 if sub else floor(2*10*log10(10*bw/1000))/2
 eirp=tx+1
 cca=5 if sub else 0
 for r in (1,2,3):
  slot=air+2+cca
  cap=floor(1000/r/slot)
  configs.append(dict(MHz=band,SF=sf,kHz=bw,copies=r,pre=pre,TX_dBm=tx,EIRP_dBm=eirp,rx_sens_dBm=sens,margin_dB=round(eirp+4-133.06425-sens,4),air_ms=round(air,6),CCA_ms=cca,slot_ms=round(slot,6),used_ms=round(30*r*slot,4),capacity=cap,eligible=int(cap>=30)))
assert len(configs)==288,len(configs)
assert len({(x['MHz'],x['kHz'],x['SF'],x['copies']) for x in configs})==288
def save(fname,rows):
 with open(fname+'.csv','w',encoding='utf-8-sig',newline='') as f:
  w=csv.DictWriter(f,fieldnames=rows[0].keys(),lineterminator='\n');w.writeheader();w.writerows(rows)
@lru_cache(None)
def bank(key):
 def ar(t,typ='f4'):return np.fromfile(key+t,dtype=typ)
 return (ar('far').astype(float)-16,ar('blocked','u1'),ar('collided','u1'), ar('jitter').reshape(-1,3))
@lru_cache(None)
def draws(train):
 return np.random.default_rng(1234 if train else 5678).random(((4800 if train else 18000)*30,3))
def run(c,key,delta=0,scale=.45,detail=False):
 sub=c['MHz']=='922.5'; copies=c['copies']; train=key=='train'
 base,blocked,collided,jitter=bank(key)
 sig=base+c['EIRP_dBm']+4+delta
 margin=sig-c['rx_sens_dBm']
 per=expit(-np.log(99)-margin/scale) if scale else 1.0*(margin<0)
 unif=draws(train)
 if detail: first=np.full(len(sig),np.inf)
 got=np.zeros(len(sig),dtype=bool); sent=got.copy()
 for k in range(copies):
  channel_free=(blocked&(1<<k))==0
  sent|=channel_free if sub else True
  ok=channel_free & ((collided&(1<<k))==0) & (unif[:,k]>=per)
  if detail:
   end=1000*k/copies+(np.arange(len(sig))%30+1)*c['slot_ms']-1+jitter[:,k]
   assert np.max(end)<=1000 and np.min(end-c['air_ms']-c['CCA_ms'])>=0
   assert np.min(np.diff(end.reshape(-1,30),axis=1)-c['air_ms']-c['CCA_ms'])>=0
   first[ok&~got]=end[ok&~got]
  got|=ok
 okm=got.reshape(-1,30)
 count=okm.sum(axis=1); allok=count==30; totals=okm.sum(axis=0)
 row=dict(good_s=int(allok.sum()),seconds=len(count),full_pct=round(100*allok.mean(),5),worst_pct=round(100*totals.min()/len(count),5),mean_pct=round(100*got.mean(),5))
 if not detail:return row
 chunks=allok.reshape(-1,900)
 d=dict(**row,failed_s=int((~allok).sum()),unbroken_900=int(chunks.all(1).sum()),min_run_pct=round(100*chunks.mean(1).min(),4),max_run_pct=round(100*chunks.mean(1).max(),4),packets=int(got.sum()),not_sent=int((~sent).sum()),sent_missing=int((sent&~got).sum()),mean_boats=round(count.mean(),5),min_boats=int(count.min()),goodput_bps=round(got.mean()*1440,3),P95_ms=round(np.percentile(first[got],95),3),last_ms=round(np.max(first[got]),3),all_above_sens_s=int(np.all(margin.reshape(-1,30)>=0,1).sum()))
 assert d['packets']+d['not_sent']+d['sent_missing']==540000
 return d,totals,chunks,okm
grid=[]
for c in configs:
 grid.append(dict(**c,**(run(c,'train') if c['eligible'] else dict(good_s='',seconds='',full_pct='',worst_pct='',mean_pct=''))))
save('grid',grid)
winners=[];res=[];vessels=[];seeds=[]
for band in ['922.5','2440']:
 eligible=[q for q in grid if q['MHz']==band and q['eligible']]
 top=sorted(eligible,key=lambda x:(-x['good_s'],-x['worst_pct'],-x['mean_pct'],x['used_ms']))
 print(band,len(top),top[0])
 w=top[0];winners.append(w)
 tests=[(a,a,0,.45) for a in ['ideal','calm','std','busy','rough','h2calmer','h3','h4','h5','h6','h3busy','h4busy']]
 tests += [('sensitivity_'+str(add),'std',add,.45) for add in [-3,-1,1,3]] + [('equal_11','std',11-w['EIRP_dBm'],.45),('unity','std',-5,.45),('ideal_gain','std',(10*log10(25) if band=='922.5' else 16)-w['EIRP_dBm'],.45)]
 tests += [('slope_'+str(s),'std',0,s) for s in [.25,.75,0]]
 for tag,key,delta,scale in tests:
  stats,totals,chunks,okm=run(w,key,delta,scale,True)
  res.append(dict(MHz=band,scenario=tag,delta_dB=round(delta,4),slope=scale,**stats))
  if tag in ['ideal','calm','std','busy','rough','h2calmer','h3','h4','h5','h6','h3busy','h4busy','ideal_gain']:
   for j,tot in enumerate(totals):
    vessels.append(dict(MHz=band,scenario=tag,slot=j+1,received=tot,sent_or_scheduled=18000,ontime_pct=round(100*tot/18000,6)))
   for j,t in enumerate(chunks):
    worst=okm.reshape(-1,900,30)[j].sum(axis=0)
    seeds.append(dict(MHz=band,scenario=tag,seed=94500+j,success_s=int(t.sum()),seconds=900,worst_boat_slot=int(np.argmin(worst)+1),worst_boat_pct=round(100*worst.min()/900,5)))
  if tag in ['std','busy']:
   np.savetxt(tag+band+'.csv',np.column_stack((np.repeat(np.arange(94500,94520),900),np.tile(np.arange(1,901),20),okm.sum(axis=1),okm)),fmt='%d',delimiter=',',header='seed,second,received,'+','.join('B'+str(i+1) for i in range(30)),comments='')
  print(tag,*[stats[a] for a in ['good_s','full_pct','worst_pct','mean_pct','unbroken_900','not_sent','sent_missing']])
save('selected',winners);save('results',res);save('boats',vessels);save('trials',seeds)

# Re-evaluate guard and sensing times.
rows=[]
for ident,cca,guard in [('fixed',5,2),('legacy_6ms',6,2),('tight',5,1.5)]:
 for band in ['922.5','2440']:
  options=[]
  for c in configs:
   if c['MHz']!=band:continue
   q=c.copy()
   q['CCA_ms']=cca if band=='922.5' else 0
   q['slot_ms']=q['air_ms']+q['CCA_ms']+guard
   q['capacity']=floor(1000/q['copies']/q['slot_ms'])
   q['used_ms']=round(q['slot_ms']*30*q['copies'],5)
   if q['capacity']<30:continue
   q['eligible']=1
   train=run(q,'train')
   options.append(((-train['good_s'],-train['worst_pct'],-train['mean_pct'],q['used_ms']),q))
  q=sorted(options,key=lambda x:x[0])[0][1]
  for k in ['std','busy']:
   stats=run(q,k)
   rows.append(dict(test=ident,scenario=k,guard=guard,**q,**stats))
   print(ident,band,k,q['SF'],q['kHz'],q['used_ms'],stats['full_pct'])
save('timing',rows)
