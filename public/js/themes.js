// Captive portal designs. Used by the portal, the dashboard gallery and the server.
const THEMES = [
  { id: 'honeycomb', name: 'Honeycomb', layout: 'circles', color: '#19b83b', about: 'Dark hexagons with a rainbow glow and round packages' },
  { id: 'neon', name: 'Neon Grid', layout: 'circles', color: '#00d9ff', about: 'Night grid with glowing circles' },
  { id: 'aurora', name: 'Aurora', layout: 'tiles', color: '#3ddc97', about: 'Northern lights with glass tiles' },
  { id: 'sunset', name: 'Sunset', layout: 'tiles', color: '#f2545b', about: 'Warm orange to purple' },
  { id: 'ocean', name: 'Ocean', layout: 'circles', color: '#0a77c2', about: 'Blue water and waves' },
  { id: 'carbon', name: 'Carbon', layout: 'tiles', color: '#ffb400', about: 'Black carbon weave with gold' },
  { id: 'bubbles', name: 'Bubbles', layout: 'list', color: '#7b4ddb', about: 'Soft coloured bubbles, simple list' },
  { id: 'classic', name: 'Classic', layout: 'list', color: '#0f9d72', about: 'Clean and light, loads fastest' },
];
if (typeof module !== 'undefined') module.exports = { THEMES };
