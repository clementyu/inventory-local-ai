async function fetchJSON(url){ const r = await fetch(url); return r.json(); }
async function refreshStats(){
  const s = await fetchJSON('/api/stats');
  document.getElementById('stat-items').textContent = s.itemCount;
  document.getElementById('stat-borrows').textContent = s.borrowOpen;
  document.getElementById('stat-exp').textContent = s.expiringWithin7Days;
}
async function search(){
  const q = document.getElementById('q').value.trim();
  const data = await fetchJSON('/api/items?search=' + encodeURIComponent(q));
  const tb = document.querySelector('#items tbody'); tb.innerHTML = '';
  data.forEach(r => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.name || r.tag_uid}</td><td>${r.location || ''}</td><td>${r.quantity ?? 0}</td>`;
    tb.appendChild(tr);
  });
}
async function loadExpiring(){
  const data = await fetchJSON('/api/expiring?days=7');
  const tb = document.querySelector('#expiring tbody'); tb.innerHTML = '';
  data.forEach(r => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.name || r.tag_uid}</td><td>${r.quantity ?? 0} ${r.unit || ''}</td><td>${r.expiry_date || ''}</td><td>${r.location || ''}</td>`;
    tb.appendChild(tr);
  });
}
let lastLogId = 0;
async function pollLogs(){
  try {
    const r = await fetch('/api/logs?since=' + lastLogId);
    const data = await r.json();
    const box = document.getElementById('debug');
    data.items.forEach(e => {
      const line = `[${e.ts}] [${e.level}] ${e.msg}${e.meta?(' '+JSON.stringify(e.meta)):""}`;
      box.textContent += (box.textContent ? '\n' : '') + line;
      lastLogId = Math.max(lastLogId, e.id);
    });
    box.scrollTop = box.scrollHeight;
  } catch (e) {}
  setTimeout(pollLogs, 1500);
}
document.getElementById('btn-search').addEventListener('click', search);
document.getElementById('q').addEventListener('keydown', (e)=>{ if(e.key==='Enter') search(); });
refreshStats(); search(); loadExpiring(); pollLogs();
