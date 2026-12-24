export const samples = [
  ['Good Boy','Jason Lovett','Teaching Bicho to play fetch','Adventure'],
  ['Mossbrook','mossy','Painting a village in pixels','Cozy sim'],
  ['Neon Apex','devkai','Tuning drift physics','Racing'],
  ['Hollow Vale','luna','Designing a boss fight','Platformer'],
  ['Far Orbit','orbitlab','Building a new planet','Exploration'],
].map(([name,creator,title,category],art)=>({name,creator,title,category,art,id:'preview-'+art}));
