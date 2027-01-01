/**
 * The report and the script of the home page.
 * The script writes every value with textContent, because names and list entries are outside text.
 */
export const REPORT_HTML = `<div class="report" id="report">
<div id="verdict" hidden></div>
<ul class="sources" id="sources" aria-label="Sources">
<li data-source="GLEIF"><b>Company register</b><strong></strong><small>GLEIF, <a href="https://search.gleif.org/" rel="noopener noreferrer" target="_blank">live register<span class="skip"> (opens in a new tab)</span></a></small></li>
<li data-source="OFAC_SDN"><b>United States</b><strong></strong><small>OFAC SDN list</small></li>
<li data-source="UN_SC"><b>United Nations</b><strong></strong><small>Security Council list</small></li>
<li data-source="EU_FSF"><b>European Union</b><strong></strong><small>Financial sanctions list</small></li>
</ul>
<article class="answer" id="answer" aria-label="Details" hidden></article>
<p class="quiet">No findings is not a clearance. Owners, directors and other lists are not checked. <a href="/limits">See the limits</a></p>
</div>`;

export const SCRIPT = String.raw`
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var status = $("status"), out = $("answer"), head = $("verdict"), sheet = $("report"), current = null;

  function el(tag, cls) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    for (var i = 2; i < arguments.length; i++) {
      var part = arguments[i];
      if (part === null || part === undefined) continue;
      node.append(part.nodeType ? part : String(part));
    }
    return node;
  }
  function bdi(text) { return el("bdi", "", text); }
  /** Our sentences put names between double quotes; each gets its own direction. */
  function prose(tag, cls, text) {
    var node = el(tag, cls);
    String(text).split(/("[^"]*")/).forEach(function (s) {
      if (s.length > 2 && s[0] === '"') node.append('"', bdi(s.slice(1, -1)), '"');
      else linked(node, s);
    });
    return node;
  }
  function linked(node, text) {
    text.split(/(https:\/\/[^\s,;)]+)/).forEach(function (s) {
      if (s.indexOf("https://") !== 0) { node.append(s); return; }
      var stop = /[.]$/.test(s) ? "." : "";
      var url = stop ? s.slice(0, -1) : s;
      node.append(link(url, host(url)), stop);
    });
  }
  function host(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return "source"; } }
  function link(url, text) {
    if (!/^https:\/\//.test(url || "")) return el("span", "", text);
    var a = el("a", "", text);
    a.href = url; a.rel = "noopener noreferrer"; a.target = "_blank";
    a.append(el("span", "skip", " (opens in a new tab)"));
    return a;
  }
  function rows(pairs) {
    var dl = el("dl");
    pairs.forEach(function (p) { if (p[1]) dl.append(el("dt", "", p[0]), el("dd", p[2] || "", p[1].nodeType ? p[1] : bdi(p[1]))); });
    return dl;
  }
  function day(iso) {
    var d = new Date(iso);
    return isNaN(d) ? String(iso || "unknown") : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }
  var regions = window.Intl && Intl.DisplayNames ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
  function place(code) {
    if (!code) return "";
    try { return regions.of(code.slice(0, 2)) + (code.length > 2 ? " (" + code + ")" : ""); } catch (e) { return code; }
  }
  var KIND = { person: "Person", entity: "Company or organisation", vessel: "Ship", aircraft: "Aircraft", other: "Other" };
  var LIST = { OFAC_SDN: "US OFAC SDN list", UN_SC: "UN Security Council list", EU_FSF: "EU sanctions list" };
  function words(text) { text = String(text || "").toLowerCase().replace(/_/g, " "); return text.charAt(0).toUpperCase() + text.slice(1); }

  function verdict(kind, title, means, sum) {
    return el("div", "verdict " + kind, el("h2", "", title), el("div", "", el("p", "means", means), prose("p", "sum", sum)));
  }
  function bullets(items) {
    var ul = el("ul", "plain");
    items.forEach(function (t) { ul.append(prose("li", "", t)); });
    return ul;
  }

  /** Up to four entries in the open; of a longer list the first three, the others behind one line. */
  function entries(part, items) {
    var show = items.length > 4 ? 3 : 4, open = el("ul", "entries"), more = el("ul", "entries");
    items.forEach(function (li, i) { (i < show ? open : more).append(li); });
    part.append(open);
    if (items.length > show) part.append(el("details", "more", el("summary", "", "Show " + (items.length - show) + " more"), more));
  }

  function registerPart(r) {
    var part = el("section", "part", el("h3", "", "Is it real?"));
    if (!r) {
      part.append(el("p", "says", "Not looked up"), el("p", "", "The company register could not be reached. This says nothing about whether the company exists."));
      return part;
    }
    var found = r.verdict === "match";
    part.append(el("p", "says", found ? (r.active === true ? "On record, active" : r.active === false ? "On record, not active" : "On record, status unknown")
      : r.verdict === "possible" ? "Undecided" : "Not found"));
    if (found) {
      part.append(rows([
        ["Legal name", r.legal_name], ["Register no.", r.registration_id, "code"], ["Registered at", r.registered_at], ["Country", place(r.jurisdiction)],
        ["Address", r.registered_address], ["Incorporated", r.incorporated ? day(r.incorporated) : ""], ["LEI", r.lei, "code"],
        ["Former names", (r.previous_names || []).join("; ")],
        ["Events", (r.legal_events || []).map(function (e) { return words(e.type) + ", " + words(e.status).toLowerCase() + (e.effective_date ? ", " + day(e.effective_date) : ""); }).join("; ")]
      ]));
    } else {
      part.append(prose("p", "", (r.reasons || [])[0] || r.summary));
    }
    var others = found ? [] : (r.candidates || []).slice(0, 5);
    if (others.length) {
      part.append(el("h4", "", r.verdict === "possible" ? "Companies it could be" : "Same or similar names on record"));
      entries(part, others.map(function (c) {
        return el("li", "", el("h4", "", bdi(c.legal_name)),
          el("p", "", [place(c.jurisdiction), words(c.entity_status), c.registration_id ? "no. " + c.registration_id : ""].filter(Boolean).join(", ")),
          el("p", "", link(c.page || c.url, "Open the record")));
      }));
      if (r.candidates_total > others.length) part.append(el("p", "quiet", r.candidates_total + " companies fit in all."));
    }
    if (r.national_register) part.append(el("p", "", "National register: ", link(r.national_register.url, r.national_register.name)));
    part.append(el("p", "quiet", "Source: ", link(r.source.url, "GLEIF"), r.source.data_date ? ", data of " + day(r.source.data_date) + "." : ".",
      " Covers only companies with an LEI."));
    return part;
  }

  function says(s) {
    return s.verdict === "match" ? "A listed name matches" : s.verdict === "none" ? "No similar name found" : s.matches.length ? "Undecided: a similar name" : "Not screened";
  }
  function listPart(s, both) {
    var part = el("section", "part", el("h3", "", "Is it on a list?"), el("p", "says", says(s)));
    if (s.results && s.results.length > 1) {
      var each = el("ul", "plain");
      s.results.forEach(function (r) {
        each.append(el("li", "", bdi(r.name), ": ", r.verdict === "match" ? "matches a listed name" : r.verdict === "none" ? "no similar name found" : r.screened ? "undecided" : "not screened"));
      });
      part.append(each);
    }
    if (s.matches.length) {
      entries(part, s.matches.slice(0, 10).map(function (m) {
        return el("li", "", el("h4", "", bdi(m.entry_name)),
          el("p", "", [KIND[m.type] || m.type, m.countries.map(place).join(", "), m.birth_years.length ? "born " + m.birth_years.join(" or ") : ""].filter(Boolean).join(", ")),
          rows([
            ["Source", link(m.source.url, (LIST[m.list] || m.list) + ", entry " + m.entry_id)],
            ["Matched on", m.matched_name !== m.entry_name ? m.matched_name : ""],
            ["Programme", m.programs.join(", ")], ["Listed", m.listed_on ? day(m.listed_on) : ""],
            ["Similarity", Math.round(m.score * 100) + " of 100"],
            ["Why", prose("span", "", m.reasons.join(". ").replace(/\.\./g, ".") + ".")]
          ]));
      }));
    } else if (s.verdict === "none") {
      part.append(el("p", "", "Searched in the OFAC, UN and EU lists. Other countries’ lists and ownership are not covered."));
    } else if (both) {
      part.append(prose("p", "", s.summary));
    } else {
      return null;
    }
    part.append(el("p", "quiet", "A name match is a candidate, not proof of identity."));
    return part;
  }

  var OUTCOME = {
    hold: ["Hold", "A listed name matches. Compare the details before you go on."],
    review: ["Review", "Something is open. The reasons and the next steps are below."],
    no_findings: ["No findings", "On record, active, and no similar name on these lists. This is not a clearance."]
  };
  function show(route, body) {
    out.replaceChildren();
    report(route, body);
    var isCheck = route === "/check", s = isCheck ? body.sanctions : body;
    var kind = isCheck ? body.outcome : body.verdict === "match" ? "hold" : body.verdict === "possible" ? "review" : "none";
    var title = isCheck ? OUTCOME[kind][0] : s.verdict === "match" ? "Match" : s.verdict === "none" ? "None found" : s.matches.length ? "Undecided" : "Not screened";
    var means = isCheck ? OUTCOME[kind][1] : s.verdict === "match" ? "A listed name matches. Compare the details before you go on."
      : s.verdict === "none" ? "No similar name in the three lists. This is not a clearance."
      : s.matches.length ? "A similar name is listed. Compare the details below." : "This says nothing about whether the name is listed.";
    // The source lines give the lists and their dates.
    var full = body.summary.replace(/ ?Lists checked: [^.]*\./, "").replace(/^(Hold|Match): /, ""), sum = full;
    // Score and reasons stand with the entries below, so the long text is folded; nothing of it is lost.
    var early = isCheck ? null : /^([^]*?) Score [\d.]+\. Why: /.exec(full);
    if (early) sum = early[1] + " A name match is a candidate, not proof of identity.";
    var top = verdict(kind, title, means, sum);
    if (early) top.lastChild.append(el("details", "full", el("summary", "", "Full summary"), prose("p", "sum", full)));
    head.replaceChildren(top);
    // The summary already repeats what we left out, so only what is not in sight is shown as a note.
    var notes = (body.warnings || []).filter(function (w) { return sum.indexOf(w.message) < 0; });
    if (notes.length) out.append(el("section", "part wide", el("h3", "", "Please note"), bullets(notes.map(function (w) { return w.message; }))));
    if (isCheck) out.append(el("section", "part wide next", el("h3", "", "What to do next"), bullets(body.next_steps)));
    out.append(el("div", isCheck ? "pair two" : "pair one", isCheck ? registerPart(body.registry) : "", listPart(s, isCheck) || ""));
    var raw = el("details", "part raw", el("summary", "", "Full answer as JSON"), el("pre", "", JSON.stringify(body, null, 2)));
    raw.lastChild.tabIndex = 0;
    raw.lastChild.setAttribute("aria-label", "Full answer as JSON");
    raw.lastChild.setAttribute("role", "region");
    out.append(raw);
    out.hidden = head.hidden = false;
    status.className = "told";
    status.textContent = title + ". " + means;
    // Move only when the verdict is not in view already.
    var at = head.getBoundingClientRect();
    if (at.top >= 0 && at.bottom <= innerHeight) return;
    var still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    sheet.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  }

  /** One line for each source: hit, open, said (an answer without a finding) or busy. */
  function tell(id, state, text) {
    var li = $("sources").querySelector('[data-source="' + id + '"]');
    if (state) li.dataset.state = state; else delete li.dataset.state;
    li.querySelector("strong").textContent = text;
  }
  function report(route, body) {
    var s = route === "/check" ? body.sanctions : body, r = body.registry;
    if (route !== "/check") tell("GLEIF", "", "Not asked: companies only");
    else if (!r) tell("GLEIF", "open", "Could not be reached");
    else if (r.verdict === "match") tell("GLEIF", r.active === true ? "said" : "open", r.active === true ? "On record, active" : r.active === false ? "On record, not active" : "On record, status unknown");
    else tell("GLEIF", "open", r.verdict === "possible" ? "Undecided" : "Not found");
    Object.keys(LIST).forEach(function (id) {
      var own = s.matches.filter(function (m) { return m.list === id; });
      var best = Math.max.apply(null, own.map(function (m) { return m.score; }).concat(0));
      if (own.length) tell(id, s.verdict === "match" && best >= 0.85 ? "hit" : "open", s.verdict === "match" && best >= 0.85 ? "Listed name matches" : "Similar name listed");
      else if (s.verdict === "possible" && !s.matches.length) tell(id, "open", "Not screened");
      else tell(id, "said", "No similar name");
    });
  }
  function idle() { ["GLEIF"].concat(Object.keys(LIST)).forEach(function (id) { tell(id, "", ""); }); }
  function pick(id) {
    document.querySelectorAll("form").forEach(function (f) { f.hidden = f.id !== id; });
    document.querySelectorAll(".switch button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.pick === id)); });
  }

  function fail(form, message, param) {
    idle();
    head.hidden = out.hidden = true;
    var box = form.querySelector(".fault");
    box.textContent = message.charAt(0).toUpperCase() + message.slice(1);
    status.textContent = "";
    var field = param && form.elements[param];
    if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
  }
  function reset() {
    document.querySelectorAll(".fault").forEach(function (f) { f.textContent = ""; });
    document.querySelectorAll("[aria-invalid]").forEach(function (f) { f.removeAttribute("aria-invalid"); });
    document.querySelectorAll(".go").forEach(function (b) { b.removeAttribute("aria-disabled"); b.textContent = b.dataset.label || b.textContent; });
    status.className = "";
  }

  async function ask(form) {
    if (current) current.abort();
    var mine = current = new AbortController();
    var timer = setTimeout(function () { mine.late = true; mine.abort(); }, 60000);
    var route = form.getAttribute("action"), body = {};
    new FormData(form).forEach(function (v, k) { if (v.trim()) body[k] = v; });
    reset();
    out.hidden = true;
    // The verdict's place is held while we wait, so the answer lands without a jump. The status line does the speaking.
    var wait = el("div", "verdict busy", el("p", "word", route === "/check" ? "Checking" : "Screening"), el("p", "means", bdi(body.company || body.name || "")));
    wait.setAttribute("aria-hidden", "true");
    head.replaceChildren(wait);
    head.hidden = false;
    // On a phone the status line is below the screen, so the button says it too.
    var go = form.querySelector(".go");
    go.dataset.label = go.textContent;
    go.textContent = route === "/check" ? "Checking\u2026" : "Screening\u2026";
    go.setAttribute("aria-disabled", "true");
    idle();
    Object.keys(LIST).concat(route === "/check" ? "GLEIF" : []).forEach(function (id) { tell(id, "busy", "Checking\u2026"); });
    status.textContent = route === "/check" ? "Asking the company register and the three lists. This can take a few seconds." : "Searching the three lists.";
    try {
      // POST keeps the name out of the address and the browser history.
      var res = await fetch(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: mine.signal });
      var data = await res.json();
      if (mine !== current) return;
      reset();
      if (res.ok) show(route, data);
      else fail(form, data.error.message, data.error.param);
    } catch (e) {
      if (mine !== current) return;
      reset();
      fail(form, mine.late ? "No answer after a minute. Press the button to ask again." : "The service did not answer. Check your connection, then press the button again.");
    } finally {
      clearTimeout(timer);
    }
  }

  document.querySelectorAll("form").forEach(function (form) {
    form.addEventListener("submit", function (e) { e.preventDefault(); ask(form); });
  });
  document.querySelectorAll("button[data-form]").forEach(function (b) {
    b.addEventListener("click", function () {
      var form = $(b.dataset.form);
      pick(b.dataset.form);
      document.querySelectorAll("form").forEach(function (f) { f.reset(); });
      ["company", "name", "country"].forEach(function (k) { if (b.dataset[k] && form.elements[k]) form.elements[k].value = b.dataset[k]; });
      ask(form);
    });
  });

  document.querySelectorAll(".switch button").forEach(function (b) {
    b.addEventListener("click", function () { pick(b.dataset.pick); });
  });
  document.querySelector(".switch").hidden = false;
  pick("partner");

  fetch("/health").then(function (r) { return r.json(); }).then(function (h) {
    h.lists.forEach(function (l) {
      var date = day(l.data_date).replace(/(\w{3})\w* (\d{4})$/, "$1 $2"), count = l.entries.toLocaleString("en-GB") + " entries, ";
      $("sources").querySelector('[data-source="' + l.id + '"] small').append(", " + count, link(l.page, date));
    });
  }).catch(function () { /* Each answer carries the dates of its lists. */ });
})();
`;
