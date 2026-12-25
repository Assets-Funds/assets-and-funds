// The only script of the static mock: the settings and account menus, the theme selector and the
// tabs of narrow screens.
(function () {
  var KEY = "mock-theme";

  function read() {
    try {
      return localStorage.getItem(KEY) || "light";
    } catch {
      return "light";
    }
  }

  function apply(choice) {
    var hour = new Date().getUTCHours();
    // same schedule as `isDarkAt`
    var dark =
      choice === "dark" || (choice === "auto" && (hour >= 20 || hour < 8));
    var root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.classList.toggle("light", !dark);
    root.style.colorScheme = dark ? "dark" : "light";
    // the browser toolbar follows the page, as `ThemeSchedule` does; empty until the CSS loads
    var meta = document.querySelector('meta[name="theme-color"]');
    var color = getComputedStyle(root).getPropertyValue("--background").trim();
    if (meta && color) meta.setAttribute("content", color);
    document.querySelectorAll("[data-mock-theme]").forEach(function (button) {
      var pressed = button.getAttribute("data-mock-theme") === choice;
      button.setAttribute("aria-pressed", String(pressed));
    });
  }

  // opens the menu of `button` and closes the others; without a button, closes all
  function showPanel(button) {
    document.querySelectorAll("[data-mock-panel]").forEach(function (other) {
      var panel = document.getElementById(
        other.getAttribute("data-mock-panel"),
      );
      if (!panel) return;
      var open = other === button;
      ["visible", "scale-100", "opacity-100"].forEach(function (name) {
        panel.classList.toggle(name, open);
      });
      ["invisible", "scale-95", "opacity-0"].forEach(function (name) {
        panel.classList.toggle(name, !open);
      });
      other.setAttribute("aria-expanded", String(open));
    });
  }

  document.addEventListener("change", function (event) {
    var tabs = event.target.closest("[data-mock-tabs]");
    if (tabs) location.assign(tabs.value);
  });

  apply(read()); // before the first paint
  document.addEventListener("DOMContentLoaded", function () {
    apply(read());
  });
  // after loading, and when Back restores the page as it was left
  window.addEventListener("pageshow", function () {
    apply(read());
    // the dropdown keeps the chosen view, which could then not be chosen again
    document.querySelectorAll("[data-mock-tabs]").forEach(function (tabs) {
      tabs.selectedIndex = Array.prototype.findIndex.call(
        tabs.options,
        function (option) {
          return option.defaultSelected;
        },
      );
    });
  });
  document.addEventListener("click", function (event) {
    var option = event.target.closest("[data-mock-theme]");
    if (option) {
      var choice = option.getAttribute("data-mock-theme");
      try {
        localStorage.setItem(KEY, choice);
      } catch {}
      apply(choice);
      return;
    }
    var button = event.target.closest("[data-mock-panel]");
    if (button)
      showPanel(
        button.getAttribute("aria-expanded") === "true" ? null : button,
      );
    else if (!event.target.closest("#settings-panel, #user-panel")) showPanel();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") showPanel();
  });
})();
