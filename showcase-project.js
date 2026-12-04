(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./geometry.js') : root.SurfaceGeometry,
    isNode ? require('./surface-project.js') : root.SurfaceProject);
  if (isNode) module.exports = api;
  if (root) root.ShowcaseProject = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (G, S) {
  'use strict';

  // Used only when there is no saved project. A fresh state for each surface
  // keeps material prices, placements and subsequent edits independent.
  function create(freshState) {
    if (typeof freshState !== 'function') throw new TypeError('Tasapinna algseis puudub.');
    const examples = [
      {
        name:'Valamutasapind',material:'ming-green',shapeType:'rectangle',
        points:G.rectanglePoints(2200,750),drop:80,
        holes:[
          {id:'hole-sink',type:'rect',x:850,y:220,width:550,height:400},
          {id:'hole-tap',type:'circle',x:1125,y:120,diameter:35}
        ]
      },
      {
        name:'Nurktasapind',material:'ming-green',shapeType:'l',
        points:G.lShapePoints(2200,1100,650,650),armX:650,armY:650,drop:60,
        holes:[{id:'hole-hob',type:'rect',x:1100,y:100,width:560,height:490}],
        packedInnerEdges:true
      },
      {
        name:'Köögisaar',material:'ming-green',shapeType:'custom',drop:100,
        points:[{x:150,y:0},{x:1650,y:0},{x:1800,y:150},{x:1800,y:800},
          {x:1650,y:950},{x:150,y:950},{x:0,y:800},{x:0,y:150}],holes:[]
      },
      {
        name:'Vannitoatasapind',material:'rose',shapeType:'rectangle',
        points:G.rectanglePoints(1300,600),drop:70,
        holes:[
          {id:'hole-basin',type:'circle',x:450,y:330,diameter:340},
          {id:'hole-tap',type:'circle',x:450,y:100,diameter:35}
        ]
      },
      {
        name:'Abitasapind',material:'rose',shapeType:'custom',drop:50,
        points:[{x:0,y:0},{x:1050,y:0},{x:1050,y:260},{x:950,y:360},{x:0,y:360}],holes:[]
      }
    ];
    let project;
    for (const example of examples) {
      const state = freshState();
      if (!state.slabs?.[example.material]) throw new RangeError('Näidisprojekti materjal puudub.');
      state.shapeType = example.shapeType;
      state.points = example.points.map(point => ({...point}));
      state.armX = example.armX ?? 600;
      state.armY = example.armY ?? 600;
      state.material = example.material;
      state.holes = example.holes.map(hole => ({...hole}));
      state.strips = state.points.map((_,edgeIndex) => ({
        id:'strip-'+(edgeIndex+1),edgeIndex,offset:0,
        length:G.edgeLength(state.points,edgeIndex),drop:example.drop,follow:true
      }));
      for (const stock of Object.values(state.slabs)) {
        const base = {x:180,y:180,angle:0};
        stock.placements = {top:{...base}};
        for (const edge of state.strips) {
          const a=state.points[edge.edgeIndex],b=state.points[(edge.edgeIndex+1)%state.points.length];
          const length=G.distance(a,b),t={x:(b.x-a.x)/length,y:(b.y-a.y)/length},n={x:t.y,y:-t.x};
          const origin=G.transformPoint({x:a.x+n.x*stock.gap,y:a.y+n.y*stock.gap},base);
          stock.placements[edge.id]={x:origin.x,y:origin.y,angle:Math.atan2(n.y,n.x)*180/Math.PI};
        }
        // The two edges at an inside corner cannot unfold onto the same slab
        // area. Place those blanks in the free lower and right margins.
        if (example.packedInnerEdges) {
          stock.placements['strip-3']={x:180,y:1490,angle:-90};
          stock.placements['strip-4']={x:2520,y:180,angle:0};
        }
      }
      if (!project) {
        project=S.create(state);
        S.rename(project,project.activeSurfaceId,example.name);
      } else {
        const surface=S.add(project,state);
        S.rename(project,surface.id,example.name);
      }
    }
    S.activate(project,project.surfaces[0].id);
    return project;
  }
  return Object.freeze({create});
});
