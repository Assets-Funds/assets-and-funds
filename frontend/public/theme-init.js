// same rule as `isDarkAt`: avoids a light flash before React loads while the theme is `auto`
try {
  var t = localStorage.getItem("theme");
  if (!t || t === "auto") {
    var h = new Date().getUTCHours();
    if (h >= 20 || h < 8) document.documentElement.classList.add("dark");
  }
} catch {}
