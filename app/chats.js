"use strict";
const sidebar = document.querySelector("aside");
const main = document.querySelector("main");
const modal = document.querySelector("dialog");
let state,
  loading = false;
const ar = /^ar\b/i.test(
  new URLSearchParams(location.search).get("lang") || navigator.language,
);
const t = (en, arabic) => (ar ? arabic : en);
document.documentElement.dir = t("ltr", "rtl");
document.documentElement.lang = t("en", "ar");
const workspaceLabel = t("Workspace", "مساحة العمل");
const chatsLabel = t("Chats", "المحادثات");
const back = () => window.journal.back();
const returnButton = () =>
  btn("pri", t("Write in bar", "اكتب في الشريط"), back);
const link = (name, fn) => h("button.quiet", { onclick: fn }, name);
function edit(action, label, initial = "") {
  const input = h("input", {
    maxlength: 80,
    dir: "auto",
    required: true,
    "aria-label": label,
    autocomplete: "off",
  });
  input.value = initial;
  const form = h(
    "form",
    {
      onsubmit: (e) => {
        e.preventDefault();
        if (!input.value.trim()) return input.focus();
        modal.close();
        load(action, input.value.trim());
      },
    },
    h("h2", null, label),
    input,
    h(
      ".row",
      null,
      btn("sec", t("Cancel", "إلغاء"), () => modal.close()),
      btn("pri", t("Save", "حفظ"), null, { type: "submit" }),
    ),
  );
  modal.replaceChildren(form);
  modal.showModal();
  input.select();
}
function renderSidebar() {
  const chooseWorkspace = h(
    "select",
    {
      "aria-label": workspaceLabel,
      onchange: (e) => load("openWorkspace", e.target.value),
    },
    state.workspaces.map((w) =>
      h(
        "option",
        { value: w.id, selected: w.id === state.workspace, dir: "auto" },
        w.title,
      ),
    ),
  );
  const nav = h("nav", { "aria-label": chatsLabel });
  const search = h("input", {
    type: "search",
    dir: "auto",
    placeholder: t("Find a chat", "ابحث عن محادثة"),
    "aria-label": t("Find a chat", "ابحث عن محادثة"),
    oninput: filter,
  });
  function filter() {
    const found = state.chats.filter((c) =>
      c.title
        .toLocaleLowerCase()
        .includes(search.value.toLocaleLowerCase().trim()),
    );
    nav.replaceChildren(
      ...found.map((c) =>
        h(
          "button",
          {
            title: c.title,
            dir: "auto",
            "aria-current": c.id === state.chat ? "true" : "false",
            onclick: () => load("openChat", c.id),
          },
          c.title,
        ),
      ),
    );
    if (!found.length)
      nav.append(h("small", null, t("No matching chats", "لا توجد نتائج")));
  }
  const create = t("+ New workspace", "＋ مساحة جديدة");
  const add = t("+ New chat", "＋ محادثة جديدة");
  const rename = t("Rename", "تعديل الاسم");
  sidebar.replaceChildren(
    h(".brand", null, draw("chat"), h("strong", null, "Opensky")),
    h(
      ".row",
      null,
      workspaceLabel,
      link(rename, () =>
        edit(
          "renameWorkspace",
          workspaceLabel,
          chooseWorkspace.selectedOptions[0].textContent,
        ),
      ),
    ),
    chooseWorkspace,
    btn("sec", create, () => edit("workspace", create)),
    h(
      ".row",
      null,
      chatsLabel,
      link(add, () => edit("chat", add)),
    ),
    search,
    nav,
  );
  filter();
  nav
    .querySelector("[aria-current=true]")
    ?.scrollIntoView({ block: "nearest" });
}
function eventItem(row) {
  if (row.kind === "checkpoint") {
    const labels = new Map([
      ["interrupted", t("Interrupted", "انقطع التنفيذ")],
      ["unverified", t("Needs verification", "يحتاج إلى مراجعة")],
    ]);
    return labels.has(row.text)
      ? h("p.state", null, labels.get(row.text))
      : null;
  }
  const user = row.kind === "user";
  const when = new Date(row.created);
  return h(
    user ? "article.user" : "article",
    null,
    h(
      "b",
      null,
      user
        ? t("You", "أنت")
        : row.kind === "assistant"
          ? "Opensky"
          : t("Note", "ملاحظة"),
    ),
    h(
      "time",
      { datetime: when.toISOString() },
      when.toLocaleString(document.documentElement.lang, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    ),
    h("p", { dir: "auto" }, row.text),
  );
}
function editContext() {
  const { enabled, label, scope, pin } = state.context;
  const checked = h("input", { type: "checkbox", checked: enabled });
  const note = h("textarea", {
    maxlength: 600,
    dir: "auto",
    spellcheck: "false",
    placeholder: t(
      "Example: Keep the captions in Arabic.",
      "مثال: خلي الترجمة بالعربي.",
    ),
    "aria-label": t("Pinned note", "ملاحظة مثبتة"),
  });
  note.value = pin;
  modal.replaceChildren(
    h(
      "form.context-panel",
      {
        onsubmit: (e) => {
          e.preventDefault();
          modal.close();
          load("context", {
            enabled: checked.checked,
            pin: note.value,
            scope,
            chat: state.chat,
          });
        },
      },
      h("h2", null, t("Chat context", "سياق المحادثة")),
      h("strong", { dir: "auto" }, label),
      h(
        "p",
        null,
        t(
          "Include excerpts from this chat and the note below with typed requests to this destination, even after restart. Excerpts may contain private information.",
          "عند التفعيل، هتتبعت مقتطفات من الشات والملاحظة مع طلباتك المكتوبة للوجهة دي حتى بعد إعادة التشغيل. المقتطفات ممكن تشمل معلومات خاصة.",
        ),
      ),
      h(
        "label",
        null,
        checked,
        t("Include this chat’s context", "مشاركة سياق المحادثة دي"),
      ),
      h("small", null, t("Pinned note · optional", "ملاحظة مثبتة · اختياري")),
      note,
      h(
        ".row",
        null,
        btn("sec", t("Cancel", "إلغاء"), () => modal.close()),
        btn("pri", t("Save", "حفظ"), null, { type: "submit" }),
      ),
    ),
  );
  modal.showModal();
}
function renderPage(older) {
  const chat = state.chats.find((c) => c.id === state.chat);
  if (!older) {
    renderSidebar();
    main.replaceChildren(
      h(
        "header",
        null,
        h("h1", { dir: "auto", title: chat.title }, chat.title),
        link(t("Rename chat", "تعديل اسم المحادثة"), () =>
          edit("renameChat", t("Chat name", "اسم المحادثة"), chat.title),
        ),
      ),
      h("section", { tabindex: 0, "aria-label": chat.title }),
      h(
        "footer",
        null,
        state.context
          ? link(
              state.context.enabled
                ? t("Context on", "السياق مفعّل")
                : t("Context off", "السياق متوقف"),
              editContext,
            )
          : h("small", null, t("Saved on this device", "محفوظ على هذا الجهاز")),
        returnButton(),
      ),
    );
  }
  const section = main.querySelector("section");
  const height = section.scrollHeight;
  const top = section.scrollTop;
  section.querySelector("button")?.remove();
  const cursor = state.events[0]?.revision;
  const items = state.events.map(eventItem).filter(Boolean);
  if (cursor > 1)
    items.unshift(
      link(t("Show earlier messages", "عرض الرسائل السابقة"), () =>
        load("older", cursor),
      ),
    );
  if (!cursor)
    items.push(
      h(
        ".empty",
        null,
        draw("chat"),
        h("b", null, t("Start a conversation", "ابدأ محادثة")),
        t(
          "Typed requests and replies will appear here.",
          "هنا هتظهر رسائلك المكتوبة وردود الموديل.",
        ),
      ),
    );
  section.prepend(...items);
  section.scrollTop = older
    ? top + section.scrollHeight - height
    : section.scrollHeight;
}
async function load(action = "list", value) {
  if (loading) return;
  loading = true;
  sidebar.inert = main.inert = true;
  try {
    const result = await window.journal.browse(action, value);
    if (!result) throw Error();
    state = result;
    renderPage(action === "older");
  } catch {
    sidebar.replaceChildren(h("strong", null, "Opensky"));
    main.replaceChildren(
      h(
        ".empty",
        null,
        t(
          "Couldn’t open local chats. Check your key store.",
          "تعذر فتح المحادثات المحلية. راجع مخزن المفاتيح.",
        ),
        btn("sec", t("Retry", "حاول تاني"), () => load()),
        returnButton(),
      ),
    );
  } finally {
    sidebar.inert = main.inert = false;
    loading = false;
  }
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !modal.open) back();
});
load();
