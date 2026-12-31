import { rng, waveState, antennaLoss } from '../../engine.js';
import { waterPathLoss } from '../../link-comparison.js';
import { writeFileSync } from 'node:fs';

// The Python sweep subtracts the reference EIRP + RX gain (16 dB)
// before applying the chosen LR2021 configuration to each sea state.
const spec = { eirp: 12, rxGainNet: 4, jitter: 0.5, slowSeconds: 2.2,
  maxRange: 3000, near: 500, limit: 30 };
const nominal = { tx: 0.4, rx: 3, wave: 0, body: 0, busy: 0, collision: 0,
  sigma: 4, offset: 0 };
function meanRssi(c, distance = spec.maxRange) {
  return spec.eirp + spec.rxGainNet - waterPathLoss(distance,922.5,c.tx,c.rx,'surface') + c.offset;
}

function seaLoss(c, coachWave, pose, t, distance) {
  const {x, y, heading} = pose;
  const wave = waveState(c,x,y,t);
  const roll = coachWave.roll * 0.5;
  const shift = 0.35 * (wave.elevation - coachWave.elevation);
  const tx = Math.max(0.12,c.tx*Math.cos(wave.roll)+shift);
  const rx = Math.max(0.12,c.rx*Math.cos(roll)-shift);
  const a = {x,y,heading,roll:wave.roll}, b = {x:0,y:0,roll,collector:true};
  return waterPathLoss(distance,922.5,tx,rx,'surface') + antennaLoss(c,a,b);
}
// A bank of identical weather, interference and fading draws for all schedules.
// The 1 s fading sample is shared across copies and nearby frequencies.
// Positions are stratified on an arc, rotated independently for each trial.
function bank(config, seeds, seconds, width = spec.limit) {
  const c = {...nominal,...config};
  const frames = seeds.length * seconds, len = frames*width;
  const far = new Float32Array(len), near = new Float32Array(len);
  const blocked = new Uint8Array(len), collided = new Uint8Array(len);
  const jitter = new Float32Array(len*3);
  const rho = Math.exp(-1 / spec.slowSeconds), innovation = Math.sqrt(1-rho*rho);
  for (let s=0;s<seeds.length;s++) {
    const seed = seeds[s], r = rng(seed), g = rng(seed ^ 0x531e1);
    const channel = rng(seed ^ 0xfe12), clock = rng(seed ^ 0x230);
    const normal = () => Math.sqrt(-2*Math.log(1-g()))*Math.cos(2*Math.PI*g());
    const sea = {...c, seed, waveHeight:c.wave, wavePeriod:3+3*r(),
      antennaShadow:c.body,shadowSide:'stern'};
    const fades = Array.from({length:width},normal);
    const phase = r()*Math.PI*2;
    const poses = Array.from({length:width},(_,i)=>{
      const a = phase + i*2.39996323, heading = 2*Math.PI*r();
      return [spec.maxRange,spec.near].map(d=>({x:d*Math.cos(a),y:d*Math.sin(a),heading}));
    });
    const baseFar = meanRssi(c), baseNear = meanRssi(c,spec.near);
    for(let t=0;t<seconds;t++) {
      const receiver = waveState(sea,0,0,t);
      for(let i=0;i<width;i++) {
        const idx = (s*seconds+t)*width+i;
        fades[i] = rho*fades[i]+innovation*normal();
        const f = c.sigma*fades[i];
        if (!c.wave && !c.body) {
          far[idx] = baseFar + f;
          near[idx] = baseNear + f;
        } else {
          const scale = spec.eirp+spec.rxGainNet+c.offset+f;
          far[idx] = scale-seaLoss(sea,receiver,poses[i][0],t,spec.maxRange);
          near[idx] = scale-seaLoss(sea,receiver,poses[i][1],t,spec.near);
        }
        for(let k=0;k<3;k++){
          if(channel()<c.busy) blocked[idx] |= 1<<k;
          if(channel()<c.collision) collided[idx] |= 1<<k;
          jitter[idx*3+k] = (2*clock()-1)*spec.jitter;
        }
      }
    }
  }
  return {far,near,blocked,collided,jitter,frames,width,seeds,seconds,c};
}

for (const [id,wave,body,sigma,rx,busy,collision] of [
 ['train',.5,3,4,2,0,0],['ideal',0,0,0,2,0,0],['calm',0,0,2,2,0,0],['std',.5,3,4,2,0,0],['busy',.5,3,4,2,.005,.002],['rough',1,3,4,2,.01,.005],['h3',.5,3,4,3,0,0],['h4',.5,3,4,4,0,0],['h5',.5,3,4,5,0,0],['h6',.5,3,4,6,0,0],['h3busy',.5,3,4,3,.005,.002],['h4busy',.5,3,4,4,.005,.002],['h2calmer',.5,3,2,2,0,0]]) {
 const train = id==='train', seeds = Array.from({length:train?8:20},(_,i)=> (train?22220:94500)+i);
 const b = bank({tx:1,rx,wave,body,sigma,busy,collision},seeds,train?600:900,30);
 for(const prop of ['far','blocked','collided','jitter']) writeFileSync(id+prop, Buffer.from(b[prop].buffer));
 console.log(id, b.frames, b.far[0]);
}
