/* VServe Solar calculator widget. Usage:
   <script src="https://<platform>/widget.js" data-company="your-company" async></script>
   It adds an iframe after the script tag and resizes it to fit. */
(function () {
  var s = document.currentScript;
  if (!s) return;
  var slug = s.getAttribute('data-company');
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return;
  var base = new URL(s.src).origin;
  var f = document.createElement('iframe');
  f.src = base + '/embed/' + slug;
  f.title = 'Solar estimate';
  f.loading = 'lazy';
  f.style.width = '100%';
  f.style.maxWidth = '480px';
  f.style.border = '0';
  f.style.height = '640px';
  s.parentNode.insertBefore(f, s.nextSibling);
  window.addEventListener('message', function (e) {
    if (e.origin !== base || e.source !== f.contentWindow) return;
    var d = e.data;
    if (d && d.type === 'vserve-widget-height' && typeof d.height === 'number') {
      f.style.height = Math.min(Math.max(d.height, 200), 2000) + 'px';
    }
  });
})();
