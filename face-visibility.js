(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FaceVisibility = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // Orthographic planar faces: depth is affine in screen x and y, with
  // larger depth closer to the viewer. A centroid depth is only a draw
  // order heuristic, never the source of truth for occlusion.
  const EPS=1e-6;
  function prepare(screen,depths,holes=[]){
    if(screen.length<3||depths.length!==screen.length)return null;
    const o=screen[0],d0=depths[0];
    let i=1,j=0,len=0,cross=0;
    for(let k=1;k<screen.length;k++){
      const p=screen[k],v=(p.x-o.x)**2+(p.y-o.y)**2;
      if(v>len){i=k;len=v;}
    }
    const u={x:screen[i].x-o.x,y:screen[i].y-o.y};
    for(let k=1;k<screen.length;k++){
      const p=screen[k],det=u.x*(p.y-o.y)-u.y*(p.x-o.x);
      if(Math.abs(det)>Math.abs(cross)){j=k;cross=det;}
    }
    if(!Number.isFinite(cross)||Math.abs(cross)<1e-8)return null;
    const v={x:screen[j].x-o.x,y:screen[j].y-o.y},du=depths[i]-d0,dv=depths[j]-d0;
    const plane={x:o.x,y:o.y,d:d0,a:(du*v.y-dv*u.y)/cross,b:(u.x*dv-v.x*du)/cross};
    if(!Object.values(plane).every(Number.isFinite))return null;
    const bounds=screen.reduce((b,p)=>({minX:Math.min(b.minX,p.x),minY:Math.min(b.minY,p.y),maxX:Math.max(b.maxX,p.x),maxY:Math.max(b.maxY,p.y)}),{minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity});
    return {screen,rings:[screen,...holes],plane,bounds,depth:depths.reduce((sum,d)=>sum+d,0)/depths.length};
  }
  function depthAt(face,p){const q=face.plane;return q.d+q.a*(p.x-q.x)+q.b*(p.y-q.y);}
  function overlap(a,b){return a.minX<b.maxX+1&&a.maxX>b.minX-1&&a.minY<b.maxY+1&&a.maxY>b.minY-1;}
  // Clip each contour by a single affine half-plane. For a concave
  // contour this may create coincident bridge edges on the clip line;
  // even-odd filling cancels those bridges and preserves separate islands.
  function halfPlane(ring,signed){
    const out=[];
    let p=ring[ring.length-1],s=signed(p);
    for(const q of ring){
      const t=signed(q),inside=s>0,nextInside=t>0;
      if(inside!==nextInside){const f=s/(s-t);out.push({x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f});}
      if(nextInside)out.push(q);
      p=q;s=t;
    }
    return out;
  }
  // Returns just the portion of a previous face which is in front of
  // this face. Subtract the returned rings with an even-odd canvas clip.
  // Hole contours are clipped by the identical depth plane, so they
  // never accidentally occlude the stone visible through them.
  function nearerRings(face,previous){
    if(!face||!previous||!overlap(face.bounds,previous.bounds))return [];
    const signed=p=>depthAt(previous,p)-depthAt(face,p)-EPS;
    const values=previous.screen.map(signed);
    if(!values.some(v=>v>0))return [];
    if(values.every(v=>v>0))return previous.rings;
    const outer=halfPlane(previous.screen,signed);
    if(outer.length<3)return [];
    return [outer,...previous.rings.slice(1).map(r=>halfPlane(r,signed)).filter(r=>r.length>=3)];
  }
  function ringContains(ring,p){
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const a=ring[i],b=ring[j];
      if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    }
    return inside;
  }
  function contains(rings,p){return rings.reduce((inside,ring)=>ringContains(ring,p)?!inside:inside,false);}
  function frontAt(faces,p){
    let best=null,depth=-Infinity;
    for(const face of faces){
      if(!face||p.x<face.bounds.minX||p.x>face.bounds.maxX||p.y<face.bounds.minY||p.y>face.bounds.maxY||!contains(face.rings,p))continue;
      const z=depthAt(face,p);
      if(z>=depth-EPS){best=face;depth=z;}
    }
    return best;
  }
  return Object.freeze({prepare,depthAt,nearerRings,contains,frontAt});
});
