// Carga el sistema de diseño: usa _ds_bundle.js si existe; si no, compila los .jsx de components/ en el navegador.
(function () {
  var base = document.currentScript.src.replace(/ds-loader\.js.*$/, '');
  function get(url) { try { var x = new XMLHttpRequest(); x.open('GET', url, false); x.send(); return x.status >= 200 && x.status < 300 ? x.responseText : null; } catch (e) { return null; } }
  function find() { for (var k of Object.keys(window)) { try { var v = window[k]; if (v && typeof v === 'object' && typeof v.Button === 'function' && typeof v.DataTable === 'function') return v; } catch (e) {} } return null; }
  var bundle = get(base + '_ds_bundle.js');
  if (bundle) { try { (0, eval)(bundle); } catch (e) { console.warn('bundle', e); } }
  var ns = find();
  if (!ns) {
    var files = ['core/Icon', 'actions/Button', 'actions/IconButton', 'forms/Input', 'forms/Select', 'forms/Checkbox', 'forms/Radio', 'forms/Switch',
      'surfaces/Card', 'surfaces/Dialog', 'surfaces/Tooltip', 'feedback/Badge', 'feedback/Toast', 'navigation/Tabs',
      'data/Delta', 'data/Stat', 'data/DataTable', 'data/RiskScale'];
    var src = '', names = [];
    files.forEach(function (f) {
      var t = get(base + 'components/' + f + '.jsx'); if (!t) return;
      var n = f.split('/')[1]; names.push(n);
      src += 'var ' + n + ' = (function(){\n' + t.replace(/^import .*$/gm, '').replace(/^export function/gm, 'function') + '\nreturn ' + n + ';})();\n';
    });
    var code = Babel.transform(src, { presets: ['react'] }).code;
    ns = new Function('React', code + '\nreturn {' + names.join(',') + '};')(window.React);
  }
  window.DS = ns;
})();
