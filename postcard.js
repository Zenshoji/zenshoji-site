/* はがき版は既存の zenshojiPdfData を参照するだけで、法要日程の計算を変更しない。 */
(function () {
  "use strict";

  const STORAGE_KEY = "zenshojiPdfData";
  const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
  const ERA_OFFSETS = { 大正: 1911, 昭和: 1925, 平成: 1988, 令和: 2018 };

  function utcDate(year, month, day) {
    const value = new Date(0);
    value.setUTCFullYear(year, month - 1, day);
    if (
      year < 1 || year > 9999 ||
      value.getUTCFullYear() !== year ||
      value.getUTCMonth() !== month - 1 ||
      value.getUTCDate() !== day
    ) return null;
    return value;
  }

  // 現行データには西暦ISOと和暦で作成済みの中陰日付が格納される。
  // 西暦へ表示変換するのみ。各忌日の間隔を再計算しない。
  function parseStoredDate(value) {
    const text = String(value || "").trim();
    let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (match) return utcDate(+match[1], +match[2], +match[3]);
    match = /^(\d{1,4})年(\d{1,2})月(\d{1,2})日$/.exec(text);
    if (match) return utcDate(+match[1], +match[2], +match[3]);
    match = /^(大正|昭和|平成|令和)(元|\d{1,3})年(\d{1,2})月(\d{1,2})日$/.exec(text);
    if (match) {
      const eraYear = match[2] === "元" ? 1 : Number(match[2]);
      return eraYear >= 1
        ? utcDate(ERA_OFFSETS[match[1]] + eraYear, +match[3], +match[4])
        : null;
    }
    return null;
  }

  function dateParts(date) {
    return [
      date.getUTCFullYear() + "年",
      (date.getUTCMonth() + 1) + "月",
      date.getUTCDate() + "日",
      "（" + WEEKDAYS[date.getUTCDay()] + "）"
    ];
  }

  function shortChuinName(name) {
    return ({
      "五七日（三十五日）": "五七日",
      "七七日（四十九日）": "四十九日",
      "百か日": "百ヶ日"
    })[name] || name;
  }

  function buildModel(data) {
    if (!data || data.documentMode === "handwrittenChuin" ||
      data.options?.documentMode === "handwrittenChuin") {
      throw new Error("手書き用中陰表は従来のA4版から作成してください。");
    }
    const death = parseStoredDate(data.deathDateIso) ||
      parseStoredDate(data.deathDateGregorian) || parseStoredDate(data.deathDateJapanese);
    if (!death || !Array.isArray(data.chuin) || !data.chuin.length ||
      !Array.isArray(data.nenkai) || !data.nenkai.length) {
      throw new Error("印刷用の日程情報が不足しています。入力画面からもう一度作成してください。");
    }
    const chuin = data.chuin.map(function (row) {
      const date = parseStoredDate(row.dateIso) || parseStoredDate(row.date);
      if (!date || !row.name) throw new Error("中陰表の日付を確認できません。入力画面からもう一度作成してください。");
      return { name: shortChuinName(String(row.name)), parts: dateParts(date) };
    });
    const nenkai = data.nenkai.map(function (row) {
      const year = /^(\d{1,4})年?$/.exec(String(row.year || "").trim());
      if (!row.name || !year) throw new Error("年回表の年を確認できません。入力画面からもう一度作成してください。");
      return { name: String(row.name), year: year[1] + "年" };
    });
    let age = String(data.age ?? "").trim();
    if (!/^\d{1,3}$/.test(age) || Number(age) < 1 || Number(age) > 150) age = "";
    return {
      name: String(data.name || "").trim(),
      age: age,
      death: death,
      deathText: dateParts(death).slice(0, 3).join("") + "亡",
      chuin: chuin,
      nenkai: nenkai,
      temple: {
        name: "松久山 禅昌寺",
        address: [data.temple?.postal || "〒092-0235", data.temple?.address || "北海道網走郡津別町幸町69-2"].join(" "),
        tel: String(data.temple?.tel || "0152-76-2613")
      }
    };
  }

  function ageText(age, fullAge) {
    const counted = age ? "行年" + age + "才" : "";
    const full = fullAge !== "" ? "満" + fullAge + "才" : "";
    return counted && full ? counted + "（" + full + "）" : counted || full;
  }

  function defaultMode(data, death, now = new Date()) {
    const saved = data.postcardOptions?.mode;
    if (saved === "chuin" || saved === "nenkai" || saved === "both") return saved;
    const requested = data.options?.frontTableMode;
    if (requested === "chuin" || requested === "nenkai") return requested;
    const today = utcDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
    return (today.getTime() - death.getTime()) / 86400000 >= 100 ? "nenkai" : "chuin";
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { parseStoredDate, dateParts, buildModel, ageText, defaultMode };
  }
  if (typeof document === "undefined") return;

  const el = id => document.getElementById(id);
  let data, model;
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (!stored) throw new Error("印刷用の情報がありません。入力画面から作成してください。");
    data = JSON.parse(stored);
    model = buildModel(data);
  } catch (error) {
    el("error").textContent = error instanceof SyntaxError
      ? "印刷情報を読み込めません。入力画面からもう一度作成してください。"
      : error.message;
    el("error").hidden = false;
    el("errorBack").hidden = false;
    return;
  }

  const options = data.postcardOptions || {};
  const modeInputs = Array.from(document.querySelectorAll('input[name="tableMode"]'));
  const fullAgeInput = el("fullAge"), includeGuide = el("includeGuide");
  const printButton = el("printButton");
  // 同じ表面レイアウトを複製し、両方のモードでのみ2枚目を表示する。
  // IDとaria-labelledbyを一意に保ち、単独印刷時の表面は従来と同じDOMを使用。
  const secondWrap = el("tableWrap").cloneNode(true);
  secondWrap.id = "tableWrapSecond";
  secondWrap.querySelectorAll("[id]").forEach(node => { node.id += "Second"; });
  secondWrap.querySelectorAll("[aria-labelledby]").forEach(node => {
    node.setAttribute("aria-labelledby", node.getAttribute("aria-labelledby") + "Second");
  });
  secondWrap.hidden = true;
  el("guideWrap").before(secondWrap);
  const firstSheet = id => el(id);
  const secondSheet = id => el(id + "Second");
  const sheets = [firstSheet, secondSheet];
  const visibleSheets = () => secondWrap.hidden ? [firstSheet] : sheets;
  const validFullAge = value => /^\d{1,3}$/.test(value) && Number(value) >= 0 && Number(value) <= 150;
  fullAgeInput.value = validFullAge(String(options.fullAge ?? "")) ? options.fullAge : "";
  includeGuide.checked = options.includeGuide === true;
  modeInputs.forEach(input => { input.checked = input.value === defaultMode(data, model.death); });
  sheets.forEach(sheet => {
    sheet("personName").textContent = model.name;
    sheet("prefix").hidden = sheet("suffix").hidden = !model.name;
    sheet("deathText").textContent = model.deathText;
  });
  el("templeName").textContent = model.temple.name;
  el("templeAddress").textContent = model.temple.address;
  el("templeTel").textContent = "電話 " + model.temple.tel;
  el("ageNote").textContent = model.age
    ? "入力済みの行年 " + model.age + "才を使用します。満年齢は分かる場合のみ入力してください。"
    : "行年の入力はありません。満年齢は分かる場合のみ入力してください。";
  el("controls").hidden = el("preview").hidden = false;

  function currentMode() {
    return modeInputs.find(input => input.checked)?.value || "chuin";
  }

  function span(className, text) {
    const node = document.createElement("span");
    if (className) node.className = className;
    node.textContent = text;
    return node;
  }

  function buildTable(mode, sheet) {
    const title = mode === "nenkai" ? "年回表" : "中陰表";
    sheet("tableTitle").textContent = title;
    sheet("tablePaper").setAttribute("aria-label", title + "の印刷プレビュー");
    const rows = model[mode].map(function (row) {
      const tr = document.createElement("tr"), th = document.createElement("th"), td = document.createElement("td");
      th.scope = "row";
      th.append(span("distributed", row.name));
      if (mode === "chuin") {
        const date = span("detailed-date", "");
        row.parts.forEach(part => date.append(span("", part)));
        td.append(date);
      } else {
        td.append(span("year-only", row.year));
      }
      tr.append(th, td);
      return tr;
    });
    sheet("tableRows").replaceChildren(...rows);
    sheet("chuinFooter").hidden = mode !== "chuin";
    sheet("nenkaiFooter").hidden = mode !== "nenkai";
  }

  function saveOptions(mode) {
    // 現在の故人情報に紐づく選択のみを保持。次の故人の既存入力からは新規データになる。
    data.postcardOptions = {
      mode: mode,
      fullAge: validFullAge(fullAgeInput.value) ? fullAgeInput.value : "",
      includeGuide: includeGuide.checked
    };
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (_) {}
  }

  function render() {
    const mode = currentMode();
    const both = mode === "both";
    secondWrap.hidden = !both;
    buildTable(both ? "chuin" : mode, firstSheet);
    if (both) buildTable("nenkai", secondSheet);
    const age = ageText(model.age, validFullAge(fullAgeInput.value) ? fullAgeInput.value : "");
    visibleSheets().forEach(sheet => { sheet("ageText").textContent = age; });
    el("guideNote").textContent = both
      ? "ご案内は3ページ目に1枚だけ出力します。3枚を別々のはがきにする場合は片面印刷を選択してください。"
      : "ご案内は2ページ目に出力します。両面印刷はプリンターの印刷設定で選択してください。";
    el("guideControls").hidden = el("guideWrap").hidden = !includeGuide.checked;
    saveOptions(mode);
    fitAndValidate();
  }

  function horizontalOverflow(node) {
    return node.scrollWidth > node.clientWidth + 1;
  }
  function verticalOverflow(node) {
    return node.scrollHeight > node.clientHeight + 1;
  }

  // 氏名だけを2行に分ける候補。空白で区切れる場合はそれを優先する。
  function nameBreaks(value) {
    const preferred = [], fallback = [];
    const segments = typeof Intl.Segmenter === "function"
      ? Array.from(new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(value), part => part.segment)
      : Array.from(value);
    let index = 0;
    for (let i = 0; i < segments.length - 1; i++) {
      index += segments[i].length;
      const left = segments[i], right = segments[i + 1];
      if (!value.slice(0, index).trim() || !value.slice(index).trim()) continue;
      if (/\s/u.test(right) && !/\s/u.test(left)) preferred.push(index);
      else if (!/\s/u.test(left) && !/\s/u.test(right) &&
        !/^[ッっャュョゃゅょァィゥェォぁぃぅぇぉヮゎー、。，．）)」』・\uFE00-\uFE0F\p{M}]/u.test(right) &&
        !/[（(「『]$/u.test(left)) fallback.push(index);
    }
    // 異常に長い入力では候補数を抑え、中央に近い候補を先に測る。
    const nearest = items => items.sort((a, b) => Math.abs(a - value.length / 2) -
      Math.abs(b - value.length / 2)).slice(0, 64);
    return { preferred: nearest(preferred), fallback: nearest(fallback) };
  }

  function fitSheet(sheet) {
    const name = sheet("nameLine"), personName = sheet("personName"), detail = sheet("detailLine");
    const nameOverflow = () => name.scrollWidth > name.clientWidth ||
      personName.scrollWidth > personName.clientWidth;
    name.classList.remove("name-wrapped");
    personName.textContent = model.name;
    name.style.fontSize = "";
    name.style.letterSpacing = "";
    name.style.gap = "";
    detail.style.fontSize = "";
    let size = 4.23;
    while (horizontalOverflow(detail) && size > 3.54) {
      size = Math.max(3.53, size - .1);
      detail.style.fontSize = size + "cqw";
    }

    // 通常は従来どおり1行。約16ptまでで収まらない場合だけ、氏名部分を2行にする。
    size = 7.06;
    const minOneLineSize = 5.65, minNameSize = 3.18;
    while (nameOverflow() && size > minOneLineSize) {
      size = Math.max(minOneLineSize, size - .14);
      name.style.fontSize = size + "cqw";
    }
    let nameInvalid = nameOverflow();
    if (nameInvalid) {
      name.classList.add("name-wrapped");
      const parts = nameBreaks(model.name);
      const setBreak = index => {
        personName.replaceChildren(span("name-part", model.name.slice(0, index)),
          span("name-part", model.name.slice(index)));
      };
      // それぞれの候補を実際に描画して幅を測り、長い方が最も短くなる分割を選ぶ。
      const bestBreak = candidates => {
        let best = null, bestWidth = Infinity;
        for (const index of candidates) {
          setBreak(index);
          const width = personName.getBoundingClientRect().width;
          if (width < bestWidth) { best = index; bestWidth = width; }
        }
        return best;
      };
      const doesNotFit = () => nameOverflow() || verticalOverflow(sheet("tableContent"));
      const fitTwoLines = candidates => {
        if (!candidates.length) return false;
        size = 7.06;
        name.style.fontSize = size + "cqw";
        name.style.letterSpacing = "";
        name.style.gap = "";
        const index = bestBreak(candidates);
        if (index === null) return false;
        setBreak(index);
        while (doesNotFit() && size > minOneLineSize) {
          size = Math.max(minOneLineSize, size - .14);
          name.style.fontSize = size + "cqw";
        }
        if (doesNotFit()) {
          // 文字そのものは横方向に変形させず、余分な字間・間隔を調整する。
          name.style.letterSpacing = "0";
          name.style.gap = "1cqw";
          while (doesNotFit() && size > minNameSize) {
            size = Math.max(minNameSize, size - .14);
            name.style.fontSize = size + "cqw";
          }
        }
        return !doesNotFit();
      };
      nameInvalid = !(fitTwoLines(parts.preferred) || fitTwoLines(parts.fallback));
    }
    return {
      nameInvalid,
      tableInvalid: horizontalOverflow(detail) || verticalOverflow(sheet("tableContent")) ||
        horizontalOverflow(sheet("tableContent"))
    };
  }

  function fitAndValidate() {
    // 印刷前の再評価でも非表示のプレビューを測れるよう、先に制限を解除する。
    [el("preview"), el("toolbar")].forEach(node => node.classList.remove("name-invalid"));
    const fit = visibleSheets().map(fitSheet);
    const nameInvalid = fit.some(result => result.nameInvalid);
    let warning = "";
    if (nameInvalid) {
      warning = "氏名が長く、はがきの2行に収まりません。確認画面へ戻り、A4版での印刷をご検討ください。";
    } else if (fullAgeInput.validity.badInput || (fullAgeInput.value !== "" && !validFullAge(fullAgeInput.value))) {
      warning = "満年齢は0〜150の整数を入力してください。";
    } else if (fit.some(result => result.tableInvalid)) {
      warning = "表の内容が用紙内に収まりません。氏名・年齢などの入力を確認してください。";
    } else if (includeGuide.checked && (verticalOverflow(el("guideContent")) || verticalOverflow(el("guideBody")) || horizontalOverflow(el("guideContent")))) {
      warning = "ご法要のご案内が1ページに収まりません。ブラウザーの表示・印刷設定を確認してください。";
    }
    el("layoutWarning").textContent = warning;
    el("layoutWarning").hidden = !warning;
    if (nameInvalid) [el("preview"), el("toolbar")].forEach(node => node.classList.add("name-invalid"));
    printButton.disabled = Boolean(warning);
    return !warning;
  }

  modeInputs.forEach(input => input.addEventListener("change", render));
  fullAgeInput.addEventListener("input", render);
  includeGuide.addEventListener("change", render);
  printButton.addEventListener("click", function () {
    if (fitAndValidate()) window.print();
  });
  el("backButton").addEventListener("click", function () {
    if (document.referrer.endsWith("/confirm.html")) window.history.back();
    else window.location.href = "confirm.html";
  });
  window.addEventListener("resize", fitAndValidate);
  window.addEventListener("beforeprint", fitAndValidate);
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(fitAndValidate);
    sheets.forEach(sheet => observer.observe(sheet("tablePaper")));
  }
  if (document.fonts) document.fonts.ready.then(fitAndValidate);
  render();
})();
