import assert from "node:assert/strict";
export function keyboard({ command, evaluate, waitFor }) {
  const key = async (key, code, modifiers = 0) => {
    for (const type of ["keyDown", "keyUp"])
      await command("Input.dispatchKeyEvent", {
        type,
        key,
        code: key,
        windowsVirtualKeyCode: code,
        ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}),
        modifiers,
      });
  };
  const tabTo = async (selector, back = false) => {
    // Route headings can render before the permission-dependent navigation.
    await waitFor(
      `[...document.querySelectorAll(${JSON.stringify(selector)})].some(e=>!e.matches(':disabled') && e.getClientRects().length>0)`,
    );
    for (let i = 0; i < 60; i++) {
      if (await evaluate("document.activeElement.matches(" + JSON.stringify(selector) + ")")) {
        assert.ok(
          await evaluate(`(()=>{const e=document.activeElement,s=getComputedStyle(e);
            return e.matches(':focus-visible') && e.getBoundingClientRect().width>0 &&
              ((s.outlineStyle!=='none' && parseFloat(s.outlineWidth)>0)||s.boxShadow!=='none')})()`),
          "Missing focus indicator on " + selector,
        );
        return;
      }
      await key("Tab", 9, back ? 8 : 0);
    }
    throw Error("Keyboard could not reach " + selector);
  };
  const enter = async (selector, label) => {
    await tabTo(selector);
    assert.ok(
      (await evaluate("document.activeElement.innerText")).includes(label),
      "Unexpected label on " + selector,
    );
    await key("Enter", 13);
  };
  const choose = async (selector, value, label) => {
    await tabTo(selector);
    assert.ok(
      await evaluate(
        `(() => {
          const el = document.activeElement, label = ${JSON.stringify(label)};
          return el.hasAttribute("aria-label")
            ? el.getAttribute("aria-label") === label
            : [...el.labels].some(node => node.textContent.includes(label));
        })()`,
      ),
    );
    const pos = await evaluate(
      "[...document.activeElement.options].filter(o=>!o.disabled).findIndex(o=>o.value===" +
        JSON.stringify(value) +
        ")",
    );
    assert.ok(pos >= 0, "Missing option for " + label);
    // Styled pickers navigate the options only while open. Classic selects
    // change the selected value directly when Home and ArrowDown are pressed.
    const picker = await evaluate(
      "getComputedStyle(document.activeElement).appearance === 'base-select'",
    );
    if (picker) await key("Enter", 13);
    await key("Home", 36);
    for (let i = 0; i < pos; i++) await key("ArrowDown", 40);
    if (picker) {
      assert.ok(
        await evaluate(
          "document.activeElement.matches('option') && document.activeElement.value === " +
            JSON.stringify(value),
        ),
        "Unexpected focused option for " + label,
      );
      await key("Enter", 13);
    }
    assert.ok(
      await evaluate(
        "document.activeElement.matches(" +
          JSON.stringify(selector) +
          ") && document.activeElement.value === " +
          JSON.stringify(value),
      ),
      "Selection or focus was lost for " + label,
    );
  };
  return { key, tabTo, enter, choose };
}
