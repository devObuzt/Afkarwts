"use client";

import { useEffect, useState } from "react";

/**
 * سحب السطر لمكانه.
 *
 * الجدول بينبنى على السيرفر، والمقبض بينزرع هون على السطور الموجودة —
 * نفس طريقة `ColumnSizing`: شغلة بصرية ما بتستاهل تتمرّر عبر خمس أماكن
 * بتبني خانات الجدول.
 *
 * 🔑 **بيشتغل بس على القائمة الكاملة بلا بحث ولا فلتر.** السحب بيحفظ
 * **القائمة كما هي معروضة**، فلو كان الفلتر شغّال رح نكون عم نرقّم جزء
 * من الصفوف ونترك الباقي — والنتيجة ترتيب ما حدا طلبه. لهيك المقبض
 * بيختفي مع البحث والفلتر بدل ما يشتغل غلط بصمت.
 *
 * ⚠️ والسطر المسحوب بينقّل بالـDOM فوراً، قبل ما يرد السيرفر: السحب
 * لازم يحس فوري. وإذا فشل الحفظ بترجع الصفحة تتقرا من جديد فيرجع
 * الترتيب المحفوظ — ما منخلّي الشاشة تكذب.
 *
 * 🔢 **وكبستين على المقبض بتفتح خانة رقم.** السحب من آخر قائمة من
 * 150 سطر لأولها شبه مستحيل: الجدول ما بيسكرول وإنت ماسك السطر، فلازم
 * تمسك وتنتظر وتعيد. فبكبستين بتكتب الرقم اللي بدك السطر يوقف فيه —
 * «3» معناها يصير السطر التالت والباقي ينزل سطر. نفس النتيجة بلا سحب.
 */
export function RowOrder({ formId }: { formId: number }) {
  const [said, setSaid] = useState("");

  useEffect(() => {
    const table = document.querySelector<HTMLTableElement>(".gridTable");
    const body = table?.querySelector("tbody");
    if (!table || !body) {
      return;
    }

    let dragging: HTMLTableRowElement | null = null;
    const rows = () => Array.from(body.querySelectorAll<HTMLTableRowElement>("tr[data-id]"));

    /**
     * بتزرع المقبض على كل سطر ناقصه.
     *
     * 🔴 **لازم تنعاد، مش مرة وحدة عند التركيب.** المقبض عنصر مزروع
     * من برا شجرة ريأكت — وكل كبسة بتعيد رسم الجدول («ترتيب رسمي»،
     * الترتيب الأبجدي، تعبئة الطبي) بتمسحه. أول نسخة زرعته مرة وحدة،
     * فأول كبسة ترتيب كانت بتطيّر المقبض من الصفحة وما بيرجع إلا
     * بإعادة تحميل كاملة.
     */
    function ensureGrips() {
      for (const row of rows()) {
        const cell = row.querySelector<HTMLTableCellElement>("td.colIndex");
        if (!cell || cell.querySelector(".rowGrip")) {
          continue;
        }
        const grip = document.createElement("span");
        grip.className = "rowGrip";
        grip.title = "اسحبي السطر لمكانه · أو كبستين لرقم محدّد";
        grip.setAttribute("aria-hidden", "true");
        // ⠿ — النقط الستة: المقبض المتعارف عليه للسحب، بينقرا بلا شرح.
        grip.textContent = "⠿";
        grip.draggable = true;
        cell.prepend(grip);
      }
    }

    ensureGrips();
    // المراقبة بتمسك إعادة الرسم. زرعنا إحنا بيولّد تغيير كمان، بس
    // `ensureGrips` بتلاقي المقبض موجود وبتسكت — فما في دورة.
    const watch = new MutationObserver(() => ensureGrips());
    watch.observe(body, { childList: true, subtree: true });

    function onDragStart(event: DragEvent) {
      const grip = event.target as HTMLElement;
      if (!grip.classList?.contains("rowGrip")) {
        return;
      }
      dragging = grip.closest("tr");
      if (!dragging) {
        return;
      }
      dragging.classList.add("rowDragging");
      event.dataTransfer?.setData("text/plain", dragging.dataset.id ?? "");
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
      }
    }

    function onDragOver(event: DragEvent) {
      if (!dragging) {
        return;
      }
      event.preventDefault();
      const over = (event.target as HTMLElement).closest?.("tr[data-id]") as HTMLTableRowElement | null;
      if (!over || over === dragging) {
        return;
      }
      // نص السطر هو الحد: فوقه بينحط قبله، تحته بينحط بعده.
      const box = over.getBoundingClientRect();
      const after = event.clientY > box.top + box.height / 2;
      over.parentElement?.insertBefore(dragging, after ? over.nextSibling : over);
    }

    async function onDragEnd() {
      if (!dragging) {
        return;
      }
      dragging.classList.remove("rowDragging");
      dragging = null;
      await save();
    }

    /** بتحفظ القائمة كما هي معروضة — مشتركة بين السحب وخانة الرقم. */
    async function save() {
      const ids = rows().map((row) => Number(row.dataset.id));
      renumber();
      setSaid("…");
      const response = await fetch(`/api/forms/${formId}/order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids })
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setSaid(payload.error ?? "ما انحفظ الترتيب");
        // الشاشة بتكذب لو ضل السطر بمكانه الجديد وهو مش محفوظ.
        window.location.reload();
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as { learned?: number };
      // لما تكون البلاد متلمّة، السحب بيعلّم المسار — وبينقال، لأنه
      // تغيير بيأثّر على كل دفعة جاية مش على هاي الصفحة وبس.
      setSaid(payload.learned ? `انحفظ الترتيب · واتعلّم مسار ${payload.learned} بلد` : "انحفظ الترتيب");
      window.setTimeout(() => setSaid(""), 4000);
    }

    /**
     * خانة الرقم: كبستين على المقبض ← اكتب المحل ← Enter.
     *
     * بتنزرع جوّا خانة الرقم نفسها عشان العين تضل على نفس المحل، و`Esc`
     * أو الخروج منها بيلغي بلا حفظ. الحفظ بيمرّ من نفس `save()` تبع
     * السحب، فالتعلّم والتحقق واحد بالطريقين.
     */
    function askPosition(row: HTMLTableRowElement) {
      const cell = row.querySelector<HTMLTableCellElement>("td.colIndex");
      if (!cell || cell.querySelector("input.rowJump")) {
        return;
      }
      const all = rows();
      const current = all.indexOf(row) + 1;

      const input = document.createElement("input");
      input.className = "rowJump";
      input.type = "number";
      input.min = "1";
      input.max = String(all.length);
      input.value = String(current);
      input.setAttribute("aria-label", `محل السطر من ${all.length}`);

      let done = false;
      const close = () => {
        if (done) {
          return;
        }
        done = true;
        input.remove();
      };

      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
          return;
        }
        if (event.key !== "Enter") {
          return;
        }
        event.preventDefault();

        const wanted = Number(input.value);
        // 🔑 الرقم بينحصر بالقائمة: «0» و«999» و«» كلهن مدخلات واردة من
        // خانة رقم، وولا وحدة منهن سبب يطلع السطر برّا الجدول.
        const target = Math.min(Math.max(Number.isFinite(wanted) ? Math.trunc(wanted) : current, 1), all.length);
        close();
        if (target === current) {
          return;
        }

        // 🔴 المحل بينحسب على القائمة **بلا هاد السطر**. لو انحسب على
        // القائمة الكاملة، كل نقلة لتحت بتوقف سطر أقرب من المطلوب —
        // لأنّ شيل السطر من محله بيزحّل كل اللي بعده واحد لفوق.
        const others = all.filter((item) => item !== row);
        const before = others[target - 1];
        if (before) {
          body!.insertBefore(row, before);
        } else {
          body!.appendChild(row);
        }
        void save();
      });

      input.addEventListener("blur", close);
      cell.prepend(input);
      input.focus();
      input.select();
    }

    function onDoubleClick(event: MouseEvent) {
      const grip = event.target as HTMLElement;
      if (!grip.classList?.contains("rowGrip")) {
        return;
      }
      const row = grip.closest("tr");
      if (!row) {
        return;
      }
      event.preventDefault();
      askPosition(row as HTMLTableRowElement);
    }

    /** الأرقام بتتبع العين: السطر الأول واحد مهما كان أصله. */
    function renumber() {
      rows().forEach((row, index) => {
        const cell = row.querySelector<HTMLTableCellElement>("td.colIndex");
        if (!cell) {
          return;
        }
        const link = cell.querySelector("a");
        if (link) {
          link.textContent = String(index + 1);
          return;
        }
        // بلا رابط: بنكتب الرقم ونرجّع المقبض، لأنّ `textContent`
        // بتمسح جوّا الخانة كله والمقبض منها.
        const grip = cell.querySelector(".rowGrip");
        cell.textContent = String(index + 1);
        if (grip) {
          cell.prepend(grip);
        }
      });
    }

    body.addEventListener("dblclick", onDoubleClick);
    body.addEventListener("dragstart", onDragStart);
    body.addEventListener("dragover", onDragOver);
    body.addEventListener("dragend", onDragEnd);
    body.addEventListener("drop", (event) => event.preventDefault());

    return () => {
      body.removeEventListener("dblclick", onDoubleClick);
      body.removeEventListener("dragstart", onDragStart);
      body.removeEventListener("dragover", onDragOver);
      body.removeEventListener("dragend", onDragEnd);
      watch.disconnect();
      for (const grip of Array.from(body.querySelectorAll(".rowGrip, input.rowJump"))) {
        grip.remove();
      }
    };
  }, [formId]);

  return said ? <span className="crmNote">{said}</span> : null;
}
