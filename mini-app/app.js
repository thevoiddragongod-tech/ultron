// AntiGem.storage is native and synchronous: it survives restarts and app updates.
const countEl = document.getElementById('count');
let count = AntiGem.storage.get('count', 0);
const show = () => { countEl.textContent = count; };

document.getElementById('add').addEventListener('click', () => {
  count++;
  AntiGem.storage.set('count', count);
  show();
});

document.getElementById('reset').addEventListener('click', async () => {
  if (await AntiGem.ui.confirm('Reset the counter?')) {
    count = 0;
    AntiGem.storage.set('count', 0);
    show();
    AntiGem.ui.toast('Reset');
  }
});

show();
