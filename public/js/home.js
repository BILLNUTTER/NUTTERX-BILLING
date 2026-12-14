// Landing page: design thumbnails and contact details
document.getElementById('thumbs').innerHTML = THEMES.map((t) => `<div><div class="thumb pt t-${t.id}" style="--accent:${t.color}"><i></i>
  <div class="mini ${t.layout}">${'<span></span>'.repeat(t.layout === 'list' ? 4 : 6)}</div></div>${t.name}</div>`).join('');

fetch('/api/public').then((r) => r.json()).then(({ phone, email }) => {
  const parts = [phone && `Phone: ${phone}`, email && `Email: ${email}`].filter(Boolean);
  if (parts.length) document.getElementById('contact').textContent = `Need an account? Contact us. ${parts.join(' · ')}`;
}).catch(() => {});
