/* Reports a start-up failure on screen instead of a blank page. Loaded as a
   classic script before the module so it also catches module load errors. */
(function () {
  function show(kind, detail) {
    var host = document.getElementById('view');
    if (!host) return;
    var box = document.createElement('div');
    box.className = 'alert alert-error';
    box.setAttribute('role', 'alert');
    var title = document.createElement('p');
    title.className = 'alert-text';
    title.textContent = 'DAYFLOW could not start (' + kind + '). Your saved data is untouched.';
    var pre = document.createElement('pre');
    pre.className = 'mono';
    pre.textContent = String(detail && (detail.stack || detail.message) || detail || '');
    var reload = document.createElement('button');
    reload.className = 'btn btn-small';
    reload.type = 'button';
    reload.textContent = 'Reload';
    reload.addEventListener('click', function () { location.reload(); });
    box.append(title, pre, reload);
    host.prepend(box);
  }
  window.addEventListener('error', function (event) {
    if (event && event.message) show('script error', event.error || event.message);
  });
  window.addEventListener('unhandledrejection', function (event) {
    show('promise rejection', event.reason);
  });
})();
