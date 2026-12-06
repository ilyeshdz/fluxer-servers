document.addEventListener("DOMContentLoaded", async () => {
  initSettings();
  const search = document.querySelector("#server-search");
  const sortOrder = document.querySelector("#sort-order");
  const grid = document.querySelector("#server-list");
  const detail = document.querySelector("[data-server-detail]");
  const dataUrl = document.body.dataset.serversUrl;
  const defaultBanner = document.body.dataset.defaultBanner;
  if ((!search && !detail) || !dataUrl) return;

  try {
    const response = await fetch(dataUrl);
    if (!response.ok) throw new Error("Directory data unavailable");
    const { servers: records } = await response.json();
    const servers = Object.values(records || {});
    if (grid) renderDirectory(servers, grid, defaultBanner, sortOrder);
    if (detail) renderDetail(servers.find((server) => server.slug === detail.dataset.slug), detail, defaultBanner);
  } catch {
    if (grid) grid.innerHTML = '<p class="server-grid__empty">Server listings are temporarily unavailable.</p>';
    if (detail) detail.textContent = "Server details are temporarily unavailable.";
  }
});

function initSettings() {
  const dialog = document.querySelector("#settings-dialog");
  const appearance = document.querySelector("#appearance-setting");
  const rounded = document.querySelector("#rounded-setting");
  if (!dialog || !appearance || !rounded) return;

  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem("fluxer-ui-preferences") || "{}");
  } catch {}
  appearance.value = ["system", "light", "dark"].includes(saved.appearance) ? saved.appearance : "system";
  rounded.checked = saved.rounded === true;

  function save() {
    const preferences = { appearance: appearance.value, rounded: rounded.checked };
    document.documentElement.dataset.appearance = preferences.appearance;
    document.documentElement.dataset.rounded = String(preferences.rounded);
    try {
      localStorage.setItem("fluxer-ui-preferences", JSON.stringify(preferences));
    } catch {}
  }

  document.querySelector("#settings-open").addEventListener("click", () => dialog.showModal());
  document.querySelector("#settings-close").addEventListener("click", () => dialog.close());
  appearance.addEventListener("change", save);
  rounded.addEventListener("change", save);
}

function renderDirectory(servers, grid, defaultBanner, sortOrder) {
  const search = document.querySelector("#server-search");
  const resultCount = document.querySelector("#result-count");
  const empty = document.querySelector("#no-results");
  const reset = document.querySelector("#filters-reset");
  const filters = ["category", "topic", "language"].map((key) => ({
    key,
    element: document.querySelector(`#${key}-filter`),
  }));

  for (const { key, element } of filters) {
    const values = [...new Set(servers.flatMap((server) => key === "topic" ? server.topics || [] : [server[key]]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    for (const value of values) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      element.append(option);
    }
  }

  const params = new URLSearchParams(window.location.search);
  search.value = params.get("q") || "";
  sortOrder.value = ["name", "created_at", "updated_at"].includes(params.get("sort")) ? params.get("sort") : "name";
  for (const { key, element } of filters) {
    const requested = params.get(key);
    if ([...element.options].some((option) => option.value === requested)) element.value = requested;
  }

  const cards = servers.map((server) => makeCard(server, defaultBanner));
  function sortCards() {
    const key = sortOrder.value;
    const sorted = [...servers].sort((a, b) => {
      if (key === "name") return a.name.localeCompare(b.name);
      return (Date.parse(b[key] || "") || 0) - (Date.parse(a[key] || "") || 0);
    });
    grid.replaceChildren(...sorted.map((server) => cards[servers.indexOf(server)]));
    updateShareUrl();
  }
  sortCards();

  function update() {
    const query = search.value.trim().toLocaleLowerCase();
    let visible = 0;
    for (const card of cards) {
      const matchesText = card.dataset.search.includes(query);
      const matchesFilters = filters.every(({ key, element }) => !element.value || (key === "topic" ? card.dataset.topics : card.dataset[key]).split("|").includes(element.value));
      card.hidden = !(matchesText && matchesFilters);
      if (!card.hidden) visible++;
    }
    resultCount.textContent = `Showing ${visible} of ${cards.length} ${cards.length === 1 ? "server" : "servers"}`;
    empty.hidden = visible > 0;
    reset.hidden = !search.value && filters.every(({ element }) => !element.value);
    updateShareUrl();
  }

  function updateShareUrl() {
    const next = new URL(window.location.href);
    const values = { q: search.value.trim(), sort: sortOrder.value, ...Object.fromEntries(filters.map(({ key, element }) => [key, element.value])) };
    for (const [key, value] of Object.entries(values)) {
      if (value && !(key === "sort" && value === "name")) next.searchParams.set(key, value);
      else next.searchParams.delete(key);
    }
    window.history.replaceState({}, "", next);
  }

  function restoreFromUrl() {
    const current = new URLSearchParams(window.location.search);
    search.value = current.get("q") || "";
    sortOrder.value = ["name", "created_at", "updated_at"].includes(current.get("sort")) ? current.get("sort") : "name";
    for (const { key, element } of filters) {
      const requested = current.get(key);
      element.value = [...element.options].some((option) => option.value === requested) ? requested : "";
    }
    sortCards();
    update();
  }

  search.addEventListener("input", update);
  sortOrder.addEventListener("change", sortCards);
  filters.forEach(({ element }) => element.addEventListener("change", update));
  window.addEventListener("popstate", restoreFromUrl);
  document.querySelector("#copy-search-link").addEventListener("click", async (event) => {
    const status = document.querySelector("#copy-search-status");
    try {
      await navigator.clipboard.writeText(window.location.href);
      status.textContent = "Search link copied.";
    } catch {
      status.textContent = "Could not copy the search link. You can copy it from the address bar.";
    }
  });
  reset.addEventListener("click", () => {
    search.value = "";
    filters.forEach(({ element }) => { element.value = ""; });
    update();
    search.focus();
  });
  update();
}

function makeCard(server, defaultBanner) {
  const article = document.createElement("article");
  article.className = "server-card";
  article.dataset.category = server.category || "";
  article.dataset.topics = (server.topics || []).join("|");
  article.dataset.language = server.language || "";
  article.dataset.search = [server.name, server.description, server.category, server.language, ...(server.topics || []), ...(server.features || [])].filter(Boolean).join(" ").toLocaleLowerCase();

  const badges = badgeList(server);
  if (badges) article.append(badges);

  const main = document.createElement("a");
  main.className = "server-card__main";
  main.href = `servers/${encodeURIComponent(server.slug)}/`;
  main.setAttribute("aria-label", `View ${server.name} details`);
  const saveData = navigator.connection?.saveData === true;
  if (!saveData && (server.banner || defaultBanner)) main.append(image("server-card__banner", server.banner || defaultBanner, "", defaultBanner));
  const identity = document.createElement("div");
  identity.className = "server-card__identity";
  if (server.icon) identity.append(image("server-card__logo", server.icon, ""));
  const heading = document.createElement("div");
  heading.className = "server-card__heading";
  const title = document.createElement("h2");
  title.className = "server-card__title";
  title.textContent = server.name;
  heading.append(title);
  identity.append(heading);
  const description = document.createElement("p");
  description.className = "server-card__description";
  description.textContent = server.description;
  main.append(identity, description);

  const footer = document.createElement("div");
  footer.className = "server-card__footer";
  const metadata = document.createElement("p");
  metadata.className = "server-card__metadata";
  metadata.textContent = [...new Set([server.category, server.language, ...(server.topics || [])].filter(Boolean))].join(" · ");
  const members = document.createElement("p");
  members.className = "server-card__members";
  members.textContent = countLabel(server);
  const actions = document.createElement("p");
  actions.className = "server-card__actions";
  if (server.invite_url) actions.append(link("button button--small", server.invite_url, "Join"));
  actions.append(link("server-card__website", main.href, "Details"));
  footer.append(metadata, members, actions);
  article.append(main, footer);
  return article;
}

function renderDetail(server, container, defaultBanner) {
  if (!server) {
    container.textContent = "This server listing could not be found.";
    return;
  }
  document.title = `${server.name} — Fluxer Servers`;
  container.replaceChildren();
  if (server.banner || defaultBanner) container.append(image("server-detail__banner", server.banner || defaultBanner, "", defaultBanner));
  const identity = document.createElement("div");
  identity.className = "server-detail__identity";
  if (server.icon) identity.append(image("server-detail__logo", server.icon, ""));
  const title = document.createElement("h1");
  title.className = "server-detail__title";
  title.textContent = server.name;
  identity.append(title);
  const badges = badgeList(server, "server-detail__badges");
  const description = document.createElement("p");
  description.className = "server-detail__description";
  description.textContent = server.description;
  const facts = document.createElement("dl");
  facts.className = "server-detail__facts";
  for (const [label, value] of [["Category", server.category], ["Topics", (server.topics || []).join(", ")], ["Language", server.language], ["Members", Number.isInteger(server.member_count) ? countLabel(server) : ""], ["Online now", Number.isInteger(server.online_count) ? new Intl.NumberFormat().format(server.online_count) : ""], ["Features", (server.features || []).filter((feature) => !["DISCOVERABLE", "VERIFIED"].includes(feature)).join(", ")], ["Invite expires", server.invite_expires_at ? new Date(server.invite_expires_at).toLocaleString() : (server.invite_url ? "Never" : "Not provided")], ["Server ID", server.id]]) {
    if (!value) continue;
    const row = document.createElement("div");
    row.className = "server-detail__fact";
    const term = document.createElement("dt");
    term.textContent = label;
    const fact = document.createElement("dd");
    fact.textContent = value;
    row.append(term, fact);
    facts.append(row);
  }
  const actions = document.createElement("p");
  actions.className = "server-detail__actions";
  if (server.invite_url) actions.append(link("button", server.invite_url, "Join server"));
  if (server.website) actions.append(link("server-card__website", server.website, "Website"));
  container.append(identity);
  if (badges) container.append(badges);
  container.append(description, facts, actions);
}

function badgeList(server, className = "server-card__badges") {
  if (server.badges === false) return null;
  const labels = [];
  if (server.official) labels.push("Official");
  if (server.verified) labels.push("Verified");
  if (!labels.length) return null;
  const list = document.createElement("p");
  list.className = className;
  for (const label of labels) {
    const badge = document.createElement("span");
    badge.className = `server-badge server-badge--${label.toLowerCase()}`;
    badge.textContent = label;
    list.append(badge);
  }
  return list;
}

function countLabel(server) {
  if (!Number.isInteger(server.member_count)) return "Member count unavailable";
  const prefix = server.approximate ? "About " : "";
  return `${prefix}${new Intl.NumberFormat().format(server.member_count)} members`;
}

function image(className, src, alt, fallback = "") {
  const element = document.createElement("img");
  element.className = className;
  element.src = src;
  element.alt = alt;
  element.loading = "lazy";
  element.decoding = "async";
  if (fallback && src !== fallback) element.addEventListener("error", () => { element.src = fallback; }, { once: true });
  return element;
}

function link(className, href, label) {
  const element = document.createElement("a");
  element.className = className;
  element.href = href;
  element.textContent = label;
  element.rel = "nofollow noopener";
  return element;
}
