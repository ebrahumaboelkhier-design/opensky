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
    h(
      ".tools",
      null,
      ...[
        ["skills", skillTitle, "mic"],
        ["vault", vaultTitle, "server"],
      ].map(([key, label, icon]) =>
        h(
          "button.tool",
          { "data-view": key, onclick: () => openPanel(key) },
          draw(icon),
          label,
        ),
      ),
    ),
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
    user
      ? "article.user"
      : row.kind === "note"
        ? "article.activity"
        : "article",
    { "data-ref": row.revision },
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
    btn(
      "quiet",
      t("Save to map", "حفظ في الخريطة"),
      () => editCard({ revision: row.revision, text: row.text.slice(0, 600) }),
      { "data-save-card": row.revision },
    ),
    link(t("Find related", "عرض المرتبط"), () =>
      openPanel("vault", row.revision),
    ),
  );
}
function editContext() {
  const { enabled, label, scope, pin } = state.context;
  const retrieve = h("input", {
    type: "checkbox",
    checked: state.context.retrieve,
    disabled: !enabled,
  });
  const checked = h("input", {
    type: "checkbox",
    checked: enabled,
    onchange: () => {
      retrieve.disabled = !checked.checked;
    },
  });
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
            retrieve: retrieve.checked,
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
          "Include excerpts from this chat and the note below with typed requests (also voice with --voice-memory) to this destination, even after restart. Excerpts may contain private information.",
          "عند التفعيل، هتتبعت مقتطفات من الشات والملاحظة مع طلباتك المكتوبة (والصوتية عند تشغيل --voice-memory) للوجهة دي حتى بعد إعادة التشغيل. المقتطفات ممكن تشمل معلومات خاصة.",
        ),
      ),
      h(
        "label",
        null,
        checked,
        t("Include this chat’s context", "مشاركة سياق المحادثة دي"),
      ),
      h(
        "label",
        null,
        retrieve,
        t(
          "Include eligible workspace cards automatically",
          "إضافة بطاقات مساحة العمل المسموح بها تلقائيًا",
        ),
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
          "Messages, replies and activity will appear here.",
          "هنا هتظهر رسائلك وردود الموديل والنشاط.",
        ),
      ),
    );
  section.prepend(...items);
  section.scrollTop = older
    ? top + section.scrollHeight - height
    : section.scrollHeight;
}
const scoped = (value = {}) => ({
  workspace: state.workspace,
  chat: state.chat,
  ...value,
});
const skillTitle = t("Skills", "المهارات");
const vaultTitle = t("Memory", "الذاكرة");
function openPanel(view, related) {
  for (const b of sidebar.querySelectorAll(".tool"))
    b.setAttribute("aria-pressed", String(b.dataset.view === view));
  const isSkills = view === "skills";
  const content = h("section.library", { tabindex: 0 });
  const space = state.workspaces.find((w) => w.id === state.workspace);
  main.replaceChildren(
    h(
      "header",
      null,
      h(
        ".heading",
        null,
        h("small", { dir: "auto" }, space.title),
        h("h1", null, isSkills ? skillTitle : vaultTitle),
      ),
      isSkills
        ? btn("pri", t("+ New skill", "＋ مهارة جديدة"), () => editSkill(), {
            id: "new-skill",
          })
        : draw("lock"),
    ),
    content,
    h(
      "footer",
      null,
      link(t("Back to chat", "رجوع للمحادثة"), () => load()),
      returnButton(),
    ),
  );
  if (!isSkills) return vaultView(content, related);
  if (state.demonstration?.length)
    content.append(
      h(
        ".skill",
        null,
        h("b", null, t("Recorded steps", "الخطوات المسجلة")),
        h("p", { dir: "auto" }, state.demonstration.join(" → ")),
        link(t("Review as new skill", "مراجعة وحفظ كمهارة"), () =>
          editSkill(undefined, state.demonstration),
        ),
      ),
    );
  else
    content.append(
      h(
        "small",
        null,
        t(
          "Demonstrate in the bar with /demo open chrome. Use /demo-clear to reset.",
          "جرّب في الشريط ‎/demo افتح كروم. لمسح الخطوات استخدم ‎/demo-clear.",
        ),
      ),
    );
  const items = state.skills || [];
  content.append(
    h(
      ".callout",
      null,
      draw("mic"),
      h(
        "div",
        null,
        h("b", null, t("Try a voice command", "جرّب أمر صوتي")),
        h(
          "p",
          null,
          items.length
            ? t("Run skill ", "شغّل مهارة ") + items[0].name
            : t(
                "Learn skill Morning steps open Chrome then open Calculator",
                "اتعلم مهارة صباح خطواتها افتح كروم وبعدين افتح الحاسبة",
              ),
        ),
      ),
    ),
  );
  for (const item of items) {
    const other = state.pendingSkills?.find(
      (p) => p.id === item.id && p.chat !== state.chat,
    );
    const plan = state.plan?.skillId === item.id ? state.plan : null;
    const pending = plan && !["completed", "cancelled"].includes(plan.state);
    const ambiguous = pending && plan.state !== "paused";
    const op = ambiguous ? "verified" : pending ? "resume" : "run";
    function draft() {
      if (other)
        return load("openChat", other.chat).then(() => {
          if (state.chat === other.chat) openPanel("skills", item.id);
        });
      const command = "/skill-" + op + " " + item.name;
      if (!ambiguous) return journal.back(command);
      modal.replaceChildren(
        h(
          ".context-panel",
          null,
          h("h2", null, t("Check before resuming", "راجع قبل الاستكمال")),
          h("p", { dir: "auto" }, plan.commands[plan.next]),
          h(
            "small",
            null,
            t(
              "Only confirm if this step succeeded. The bar will prepare a command to skip it.",
              "أكد بس لو الخطوة دي نجحت. هيتجهز أمر في الشريط لتخطيها.",
            ),
          ),
          btn("pri", t("I verified this step", "اتأكدت من نجاح الخطوة"), () =>
            journal.back(command),
          ),
          link(t("Cancel", "إلغاء"), () => modal.close()),
        ),
      );
      modal.showModal();
    }
    content.append(
      h(
        ".skill",
        { "data-skill": item.id },
        h(
          ".row",
          null,
          h("h2", { dir: "auto" }, item.name),
          h(
            "span.pill",
            null,
            plan
              ? plan.next + " / " + plan.commands.length
              : item.commands.length === 1
                ? t("1 step", "خطوة واحدة")
                : item.commands.length + t(" steps", " خطوات"),
          ),
        ),
        h(
          "ol",
          null,
          item.commands.map((step, i) =>
            h(
              "li",
              null,
              h(
                "span",
                null,
                plan?.next > i
                  ? "✓"
                  : ambiguous && plan.next === i
                    ? "?"
                    : String(i + 1),
              ),
              h("div", { dir: "auto" }, step),
            ),
          ),
        ),
        h(
          ".row",
          null,
          other
            ? h(
                "small",
                { dir: "auto" },
                state.chats.find((c) => c.id === other.chat)?.title,
              )
            : pending
              ? h("small", null, t("In progress", "قيد التنفيذ"))
              : link(t("Edit", "تعديل"), () => editSkill(item)),
          btn(
            "sec",
            other
              ? t("Open original chat", "فتح المحادثة الأصلية")
              : ambiguous
                ? t("Verify step", "مراجعة الخطوة")
                : pending
                  ? t("Resume in bar", "استكمال في الشريط")
                  : t("Run in bar", "تشغيل في الشريط"),
            draft,
          ),
        ),
      ),
    );
  }
  if (related) {
    const selected = [...content.querySelectorAll("[data-skill]")].find(
      (node) => node.dataset.skill === related,
    );
    selected?.classList.add("matched");
    selected?.scrollIntoView({ block: "center" });
  }
  if (!items.length)
    content.append(
      h(
        ".blank",
        null,
        h("b", null, t("Build your first shortcut", "جهّز أول مهارة")),
        h(
          "p",
          null,
          t(
            "Combine up to eight steps. Chrome, Calculator and scrolling are supported.",
            "اجمع لحد ٨ خطوات من فتح كروم والحاسبة والتمرير.",
          ),
        ),
      ),
    );
}
function editSkill(item, recorded) {
  const name = h("input", {
    dir: "auto",
    required: true,
    maxlength: 40,
    placeholder: t("Morning", "صباح"),
  });
  name.value = item?.name || "";
  const list = h(".sequence"),
    error = h("p.state", { role: "alert" });
  const steps = recorded?.slice() ||
    item?.commands.slice() || [ar ? "افتح كروم" : "open chrome"];
  const choices = ar
    ? [
        "افتح كروم",
        "افتح الحاسبة",
        "انزل تحت",
        "اطلع فوق",
        "انزل شوية",
        "اطلع شوية",
      ]
    : ["open chrome", "open calculator", "scroll down", "scroll up"];
  const add = link(t("+ Add step", "＋ إضافة خطوة"), () => {
    if (steps.length < 8) steps.push(choices[0]);
    refresh();
  });
  function refresh() {
    add.hidden = steps.length >= 8;
    list.replaceChildren(
      ...steps.map((step, i) =>
        h(
          ".row",
          null,
          i + 1,
          h(
            "select",
            {
              "aria-label": t("Step ", "خطوة ") + (i + 1),
              dir: "auto",
              onchange: (e) => (steps[i] = e.target.value),
            },
            [...new Set([...choices, step])].map((o) =>
              h("option", { selected: o === step }, o),
            ),
          ),
          btn(
            "sec",
            "↑",
            () => {
              [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]];
              refresh();
            },
            { disabled: !i, "aria-label": t("Move up", "تحريك لأعلى") },
          ),
          btn(
            "sec",
            "×",
            () => {
              steps.splice(i, 1);
              refresh();
            },
            {
              disabled: steps.length === 1,
              "aria-label": t("Remove step", "حذف الخطوة"),
            },
          ),
        ),
      ),
    );
  }
  refresh();
  async function save(remove = false) {
    if (form.inert) return;
    form.inert = true;
    try {
      const result = await journal.browse(
        "skill",
        scoped({
          id: item?.id,
          name: name.value.trim(),
          source: steps.join(" then "),
          remove,
        }),
      );
      if (!result) throw Error();
      state = result;
      modal.close();
      renderSidebar();
      openPanel("skills");
    } catch {
      error.textContent = t(
        "Check the name or finish the pending run first.",
        "راجع الاسم أو خلّص التشغيل المعلّق الأول.",
      );
      form.inert = false;
    }
  }
  const form = h(
    "form.editor",
    {
      onsubmit: (e) => {
        e.preventDefault();
        save();
      },
    },
    h(
      "h2",
      null,
      item ? t("Edit skill", "تعديل المهارة") : t("New skill", "مهارة جديدة"),
    ),
    h("label", null, t("Name", "الاسم"), name),
    list,
    add,
    error,
    h(
      ".row",
      null,
      item &&
        link(t("Delete", "حذف"), (e) => {
          const button = e.currentTarget;
          button.textContent = t("Confirm deletion", "تأكيد الحذف");
          button.onclick = () => save(true);
        }),
      btn("sec", t("Cancel", "إلغاء"), () => modal.close()),
      btn("pri", t("Save", "حفظ"), null, { type: "submit" }),
    ),
  );
  modal.replaceChildren(form);
  modal.showModal();
  name.focus();
}
function vaultView(content, related) {
  const tabs = h(
    ".switcher",
    null,
    btn("tool", t("Activity", "النشاط"), () => openPanel("vault"), {
      "aria-pressed": "true",
    }),
    btn(
      "tool",
      t("Knowledge map", "خريطة المعرفة"),
      () => knowledgeMap(content),
      { id: "map-tab" },
    ),
  );
  content.append(tabs);
  const recovery = state.recovery;
  if (
    recovery &&
    ["pending", "started", "interrupted", "unverified"].includes(recovery.state)
  ) {
    content.append(
      h(
        ".resume-box",
        null,
        h(
          "b",
          null,
          t("Check interrupted work", "مراجعة المهمة المتوقفة") +
            " #" +
            recovery.revision,
        ),
        h(
          "p",
          null,
          t("Last attempted step", "آخر خطوة تمت محاولتها") +
            " " +
            recovery.index +
            " / " +
            recovery.total +
            " · " +
            t(
              "Review sends the goal, progress and a fresh screenshot when you press Enter.",
              "عند ضغط Enter للمراجعة هيتبعت الهدف والتقدم وصورة شاشة جديدة.",
            ),
        ),
        h(
          ".row",
          null,
          link(t("Open goal", "عرض الهدف"), () =>
            load(
              "jump",
              scoped({ target: state.chat, revision: recovery.revision }),
            ),
          ),
          state.context?.enabled
            ? link(t("Prepare review", "تجهيز المراجعة"), () =>
                journal.back("/review-task #" + recovery.revision),
              )
            : state.context &&
                link(t("Sharing settings", "إعدادات المشاركة"), editContext),
        ),
      ),
    );
  }
  const q = h("input", {
    type: "search",
    dir: "auto",
    maxlength: 300,
    placeholder: t("Search messages and actions", "ابحث في الرسائل والأفعال"),
  });
  const semantic = h("input", { type: "checkbox" });
  const hits = h(".hits", { "aria-live": "polite" });
  const form = h(
    "form.row",
    {
      onsubmit: (e) => {
        e.preventDefault();
        search();
      },
    },
    q,
    btn("pri", t("Search", "بحث"), null, { type: "submit" }),
  );
  content.append(
    form,
    state.semantic &&
      h(
        "label.choice",
        null,
        semantic,
        t("Semantic search via local Ollama", "بحث دلالي عبر Ollama المحلي"),
      ),
    hits,
  );
  let generation = 0;
  async function search() {
    const id = ++generation;
    hits.replaceChildren(h("small", null, t("Searching…", "جارٍ البحث…")));
    try {
      const rows = await journal.browse(
        "vault",
        scoped({
          related: q.value.trim() ? undefined : related,
          query: q.value.trim(),
          semantic: semantic.checked,
        }),
      );
      if (!content.isConnected || id !== generation) return;
      if (!rows) throw Error();
      hits.replaceChildren(
        h(
          "small",
          null,
          q.value.trim()
            ? rows.length + t(" results", " نتيجة")
            : related
              ? t("Related messages and actions", "الرسائل والأفعال المرتبطة")
              : t(
                  "Recent activity across this workspace",
                  "آخر نشاط في مساحة العمل",
                ),
        ),
      );
      for (const row of rows) {
        const name = state.chats.find((x) => x.id === row.chat)?.title;
        hits.append(
          h(
            "button.hit",
            {
              onclick: () =>
                load(
                  "jump",
                  scoped({ target: row.chat, revision: row.revision }),
                ),
            },
            h(
              ".row",
              null,
              h("b", { dir: "auto" }, name),
              new Date(row.created).toLocaleDateString(
                document.documentElement.lang,
              ),
            ),
            h("p", { dir: "auto" }, row.text),
          ),
        );
      }
      if (!rows.length)
        hits.append(
          h(".blank", null, t("No matching activity", "مفيش نتائج مطابقة")),
        );
    } catch {
      if (id === generation)
        hits.replaceChildren(
          h(
            "p.state",
            null,
            t(
              "Check your query or local embedding model.",
              "راجع البحث أو موديل التضمين المحلي.",
            ),
          ),
        );
    }
  }
  q.focus();
  search();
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
    if (state.focus) {
      const el = main.querySelector('[data-ref="' + state.focus + '"]');
      el?.classList.add("matched");
      el?.scrollIntoView({ block: "center" });
      main
        .querySelector("section")
        .append(link(t("Newest messages", "أحدث الرسائل"), () => load()));
    }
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

function editCard(item) {
  const text = h("textarea", {
    rows: 4,
    dir: "auto",
    required: true,
    maxlength: 600,
  });
  text.value = item.text;
  const topic = h("input", {
    dir: "auto",
    maxlength: 80,
    placeholder: t("Project or file label", "اسم المشروع أو الملف"),
  });
  topic.value = item.topic || "";
  const skill = h(
    "select",
    null,
    h("option", { value: "" }, t("No linked skill", "بدون مهارة مرتبطة")),
    state.skills.map((s) =>
      h("option", { value: s.id, selected: item.skillId === s.id }, s.name),
    ),
  );
  const pin = h("input", { type: "checkbox", checked: item.pin });
  const share = h("input", { type: "checkbox", checked: item.share });
  const error = h("small", { role: "alert" });
  async function save(remove = false) {
    if (form.inert) return;
    form.inert = true;
    try {
      const result = await journal.browse(
        "card",
        scoped({
          id: item.id,
          version: item.version,
          revision: item.revision,
          text: text.value,
          topic: topic.value,
          skillId: skill.value,
          pin: pin.checked,
          share: share.checked,
          remove,
        }),
      );
      if (!result) throw Error();
      state = result;
      modal.close();
      renderSidebar();
      openPanel("vault");
      document.querySelector("#map-tab").click();
    } catch {
      error.textContent = t(
        "Check private content or reopen this card.",
        "راجع البيانات الخاصة أو افتح البطاقة تاني.",
      );
    } finally {
      form.inert = false;
    }
  }
  const form = h(
    "form.context-panel.editor.card-form",
    {
      onsubmit: (e) => {
        e.preventDefault();
        save();
      },
    },
    h(
      "h2",
      null,
      item.id
        ? t("Edit memory", "تعديل المعلومة")
        : t("Save a memory", "حفظ معلومة"),
    ),
    h(
      "small",
      null,
      t(
        "This copy can be edited or removed. The source stays in chat.",
        "تقدر تعدّل النسخة دي أو تحذفها. الأصل هيفضل في المحادثة.",
      ),
    ),
    text,
    topic,
    skill,
    h("label", null, pin, t("Pin to the top", "تثبيت في البداية")),
    h(
      "label",
      null,
      share,
      t(
        "Allow in chats with workspace retrieval enabled",
        "السماح باستخدامها في الشاتات المفعّل فيها الاسترجاع",
      ),
    ),
    h(
      "small",
      null,
      t(
        "Eligible pins are included even without a word match, within the context limit.",
        "البطاقات المثبتة المسموح بها ليها أولوية حتى بدون تطابق كلمات في حدود السياق.",
      ),
    ),
    error,
    h(
      ".row",
      null,
      item.id &&
        link(t("Delete", "حذف"), (e) => {
          e.currentTarget.textContent = t("Confirm removal", "تأكيد الحذف");
          e.currentTarget.onclick = () => save(true);
        }),
      btn("sec", t("Cancel", "إلغاء"), () => modal.close()),
      btn("pri", t("Save", "حفظ"), null, { type: "submit" }),
    ),
  );
  modal.replaceChildren(form);
  modal.showModal();
  text.focus();
}

function knowledgeMap(content) {
  const tabs = content.querySelector(".switcher");
  tabs.children[0].setAttribute("aria-pressed", "false");
  tabs.children[1].setAttribute("aria-pressed", "true");
  const filter = h("input", {
    type: "search",
    placeholder: t(
      "Filter cards, files and skills",
      "فلترة البطاقات والملفات والمهارات",
    ),
    oninput: () => {
      page = 0;
      render();
    },
  });
  const area = h(".map", { tabindex: 0 }),
    detail = h(".links-panel"),
    pager = h(".row");
  let page = 0;
  content.replaceChildren(tabs, filter, area, detail, pager);
  const name = (c) => state.chats.find((a) => a.id === c.chat)?.title;
  const skill = (c) => state.skills.find((s) => s.id === c.skillId)?.name;
  function render() {
    const query = filter.value.trim().toLowerCase();
    const hits = state.cards.filter((c) =>
      [name(c), skill(c), c.text, c.topic].some((s) =>
        s?.toLowerCase().includes(query),
      ),
    );
    const cards = hits.slice(page * 5, page * 5 + 5);
    area.replaceChildren();
    detail.replaceChildren();
    pager.replaceChildren();
    if (!cards.length) {
      area.append(
        h(
          ".blank",
          null,
          h("b", null, t("No cards here yet", "لسه مفيش بطاقات هنا")),
          h(
            "p",
            null,
            t(
              "Select Save to map under a message to connect a chat, project and skill.",
              "اختار «حفظ في الخريطة» تحت رسالة لربط المحادثة بمشروع ومهارة.",
            ),
          ),
          link(t("Back to chat", "العودة للمحادثة"), () => load()),
        ),
      );
      return;
    }
    const left = [...new Set(cards.map((c) => c.chat))];
    const right = [
      ...new Set(
        cards.flatMap((c) =>
          [
            c.topic && "topic:" + c.topic,
            skill(c) && "skill:" + c.skillId,
          ].filter(Boolean),
        ),
      ),
    ];
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    const field = h(".graph-field", null, svg);
    const col = (items, renderItem) => h(".nodes", null, items.map(renderItem));
    const nodes = [];
    function select(c) {
      for (const [node, card] of nodes)
        node.setAttribute("aria-pressed", String(c === card));
      detail.replaceChildren(
        h(
          ".row",
          null,
          h(
            "b",
            null,
            c.share
              ? t("Eligible for context", "متاحة للسياق")
              : t("Local only", "محلية فقط"),
          ),
          link(t("Edit card", "تعديل البطاقة"), () => editCard(c)),
        ),
        h("p", { dir: "auto" }, c.text),
        h(
          ".row",
          null,
          link(t("Go to source", "فتح المصدر"), () =>
            load("jump", scoped({ target: c.chat, revision: c.revision })),
          ),
          skill(c) && link(skill(c), () => openPanel("skills", c.skillId)),
        ),
      );
    }
    function node(label, click) {
      return h(
        "button.vertex",
        { title: label, dir: "auto", onclick: click },
        label,
      );
    }
    const sources = col(left, (id) =>
      node(name(cards.find((c) => c.chat === id)), () => load("openChat", id)),
    );
    const middle = col(cards, (c) => {
      const n = node((c.pin ? "★ " : "") + c.text, () => select(c));
      nodes.push([n, c]);
      return n;
    });
    const targets = col(right, (key) => {
      const isSkill = key.startsWith("skill:");
      const label = isSkill
        ? skill(cards.find((c) => "skill:" + c.skillId === key))
        : key.slice(6);
      return node(label, () => {
        if (isSkill) return openPanel("skills", key.slice(6));
        filter.value = label;
        page = 0;
        render();
      });
    });
    field.append(sources, middle, targets);
    area.append(
      h(
        ".map-labels",
        null,
        h("small", null, chatsLabel),
        h("small", null, t("Memories", "البطاقات")),
        h("small", null, t("Links", "الروابط")),
      ),
      field,
    );
    const y = (i, n) => (100 * (i + 0.5)) / n;
    function edge(a, b, c, d) {
      const line = document.createElementNS(svg.namespaceURI, "path");
      line.setAttribute(
        "d",
        "M" +
          a +
          " " +
          b +
          " C" +
          (a + c) / 2 +
          " " +
          b +
          " " +
          (a + c) / 2 +
          " " +
          d +
          " " +
          c +
          " " +
          d,
      );
      line.setAttribute("vector-effect", "non-scaling-stroke");
      svg.append(line);
    }
    cards.forEach((c, i) => {
      const cy = y(i, cards.length);
      edge(16, y(left.indexOf(c.chat), left.length), 50, cy);
      right.forEach((key, j) => {
        if (key === "topic:" + c.topic || key === "skill:" + c.skillId)
          edge(50, cy, 84, y(j, right.length));
      });
    });
    select(cards[0]);
    pager.append(
      btn(
        "sec",
        t("Previous", "السابق"),
        () => {
          page--;
          render();
        },
        { disabled: !page },
      ),
      h("small", null, page + 1 + " / " + Math.ceil(hits.length / 5)),
      btn(
        "sec",
        t("Next", "التالي"),
        () => {
          page++;
          render();
        },
        { disabled: hits.length <= (page + 1) * 5 },
      ),
    );
  }
  render();
}
