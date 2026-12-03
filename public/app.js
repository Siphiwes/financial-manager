/* PocketLedger — the sidebar rail.
 * The collapsed state lives on <html> (class nav-collapsed), is remembered in
 * localStorage and is applied in the document head before first paint, so it
 * survives every page change without a flash. */
(function () {
  var KEY = "pocketledger-nav-collapsed";

  function sync() {
    var collapsed = document.documentElement.classList.contains("nav-collapsed");
    var buttons = document.querySelectorAll("[data-nav-toggle]");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute("aria-expanded", collapsed ? "false" : "true");
      buttons[i].setAttribute("aria-label", collapsed ? "Expand the sidebar" : "Collapse the sidebar");
    }
  }

  document.addEventListener("click", function (e) {
    var target = e.target instanceof Element ? e.target.closest("[data-nav-toggle]") : null;
    if (!target) return;
    var collapsed = document.documentElement.classList.toggle("nav-collapsed");
    try {
      localStorage.setItem(KEY, collapsed ? "1" : "0");
    } catch (err) {
      /* private mode: the rail still toggles, it just is not remembered */
    }
    sync();
  });

  document.addEventListener("DOMContentLoaded", sync);
  document.addEventListener("app:swapped", sync);
})();

/* PocketLedger — the money coach pop-up.
 * The launcher and the header button both toggle the same panel; the thread
 * loads itself with htmx on first paint, Enter sends, Escape closes, and the
 * thread is pinned to the newest answer after every swap. */
(function () {
  function panel() {
    return document.getElementById("ai-panel");
  }

  function pinToEnd() {
    var thread = document.getElementById("ai-thread");
    if (thread) thread.scrollTop = thread.scrollHeight;
  }

  function setOpen(open) {
    var p = panel();
    if (!p) return;
    p.hidden = !open;
    var buttons = document.querySelectorAll("[data-ai-toggle]");
    for (var i = 0; i < buttons.length; i++) buttons[i].setAttribute("aria-expanded", open ? "true" : "false");
    if (!open) return;
    var input = p.querySelector("[data-ai-input]");
    if (input) input.focus();
    pinToEnd();
  }

  document.addEventListener("click", function (e) {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest("[data-ai-toggle]")) {
      var p = panel();
      setOpen(!!p && p.hidden);
      return;
    }
    if (e.target.closest("[data-ai-close]")) {
      setOpen(false);
      return;
    }
    var chip = e.target.closest("[data-ai-ask]");
    if (chip) {
      var form = document.getElementById("ai-form");
      var box = form && form.querySelector("[data-ai-input]");
      if (!form || !box) return;
      box.value = chip.getAttribute("data-ai-ask") || "";
      form.requestSubmit();
    }
  });

  document.addEventListener("keydown", function (e) {
    var p = panel();
    if (e.key === "Escape" && p && !p.hidden) {
      setOpen(false);
      return;
    }
    if (e.key !== "Enter" || e.shiftKey) return;
    var box = e.target instanceof Element ? e.target.closest("[data-ai-input]") : null;
    if (!box) return;
    e.preventDefault();
    var form = document.getElementById("ai-form");
    if (form && box.value.trim()) form.requestSubmit();
  });

  document.addEventListener("htmx:afterSwap", function (e) {
    var t = e.target;
    if (t && t instanceof Element && (t.id === "ai-thread" || t.closest("#ai-thread"))) pinToEnd();
  });
})();

/* PocketLedger — the statement drop zone: drag a file onto it, or browse.
 * The file still travels in the ordinary form POST; this only fills the input,
 * names the chosen file and refuses anything over the size limit. */
(function () {
  var MAX = 20 * 1024 * 1024;

  function showName(zone, file) {
    var out = zone.querySelector("[data-file-name]");
    if (!out) return;
    if (!file) {
      out.classList.add("hidden");
      out.textContent = "";
      return;
    }
    var mb = file.size / 1024 / 1024;
    var size = mb >= 1 ? mb.toFixed(1).replace(".", ",") + " MB" : Math.round(file.size / 1024) + " KB";
    out.textContent = file.size > MAX ? file.name + " — " + size + " is over the 20MB limit" : file.name + " · " + size;
    out.classList.remove("hidden");
  }

  document.addEventListener("dragover", function (e) {
    var zone = e.target instanceof Element ? e.target.closest("[data-dropzone]") : null;
    if (!zone) return;
    e.preventDefault();
    zone.classList.add("is-over");
  });

  document.addEventListener("dragleave", function (e) {
    var zone = e.target instanceof Element ? e.target.closest("[data-dropzone]") : null;
    if (zone) zone.classList.remove("is-over");
  });

  document.addEventListener("drop", function (e) {
    var zone = e.target instanceof Element ? e.target.closest("[data-dropzone]") : null;
    if (!zone) return;
    e.preventDefault();
    zone.classList.remove("is-over");
    var input = zone.querySelector("[data-file-input]");
    if (!input || !e.dataTransfer || !e.dataTransfer.files.length) return;
    input.files = e.dataTransfer.files;
    showName(zone, e.dataTransfer.files[0]);
  });

  document.addEventListener("change", function (e) {
    var input = e.target instanceof Element ? e.target.closest("[data-file-input]") : null;
    if (!input) return;
    var zone = input.closest("[data-dropzone]");
    if (zone) showName(zone, input.files && input.files[0]);
  });

  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!(form instanceof HTMLFormElement)) return;
    var input = form.querySelector("[data-file-input]");
    if (!input || !input.files || !input.files.length) return;
    if (input.files[0].size <= MAX) return;
    e.preventDefault();
    var zone = input.closest("[data-dropzone]");
    if (zone) {
      zone.classList.add("is-over");
      showName(zone, input.files[0]);
      zone.scrollIntoView({ block: "center" });
    }
  });
})();
