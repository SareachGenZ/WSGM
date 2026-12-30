import { keyboard } from "./keyboard-fixture.mjs";
import assert from "node:assert/strict";
import { withBrowser } from "./browser-fixture.mjs";

export async function verifySessionsAndSwitch({
  api,
  tok,
  ids,
  webOrigin,
  webCollector,
  evA,
  evB,
  viewerRoleId,
  signIn,
}) {
  const web = (path) =>
    fetch(webOrigin + path, {
      redirect: "manual",
      headers: { cookie: webCollector.cookie, "x-wgms-partition": webCollector.partition },
    });
  const list = "/api/bff/guests/" + evA + "/list";
  const page = "/events/" + evA + "/guests";
  const check = async (active) => {
    assert.equal((await api(tok.collector, "GET", "/me")).status, active ? 200 : 401);
    assert.equal((await web("/api/bff/me")).status, active ? 200 : 401);
    const guests = await web(list);
    assert.equal(guests.status, active ? 200 : 401);
    assert.equal((await guests.text()).includes("Sokha"), active);
    const view = await web(page);
    assert.equal(view.status, active ? 200 : 307);
    if (!active) assert.ok(view.headers.get("location")?.includes("/login"));
  };
  await check(true);
  const user = "/users/" + ids.collector;
  const current = await api(tok.platformAdminOnly, "GET", user);
  assert.equal(current.status, 200);
  const disabled = await api(tok.platformAdminOnly, "POST", user + "/deactivate", {
    expectedVersion: current.json.data.version,
    reason: "Synthetic session revocation check",
  });
  assert.equal(disabled.status, 200);
  await check(false);
  console.log(
    "PASS AT-15 active collector denied immediately on Gateway, Web APIs and protected page",
  );

  const grant = await api(tok.ownerB, "POST", "/events/" + evB + "/assignments", {
    userId: ids.ownerA,
    roleId: viewerRoleId,
  });
  assert.equal(grant.status, 201);
  const session = await signIn();
  await withBrowser(
    webOrigin,
    session.cookie,
    async ({ command, waitFor, evaluate, resize }) => {
      await resize(1280);
      await command("Page.navigate", { url: webOrigin + page });
      await waitFor("document.body?.innerText.includes('Sokha')");
      const { key, tabTo } = keyboard({ command, evaluate, waitFor });
      await tabTo("#guest-search-input");
      assert.ok(
        await evaluate("document.activeElement.labels[0].textContent.includes('Search guests')"),
      );
      await evaluate(delayedSearch(list, evB));
      await command("Input.insertText", { text: "Sokha" });
      await waitFor("document.activeElement.value==='Sokha'");
      await tabTo('button[type="submit"].wedding-primary');
      assert.equal(await evaluate("document.activeElement.innerText.trim()"), "Search");
      await key("Enter", 13);
      await waitFor("document.body.innerText.includes('Clear filters')");
      await waitFor("typeof window.releaseSearch==='function'");
      const selector = 'select[aria-label="Switch wedding"]';
      await waitFor(`!!document.querySelector('select option[value="/events/${evB}"]')`);
      await tabTo(selector, true);
      // With base-select, End moves focus inside the open picker.
      const picker = await evaluate(
        "getComputedStyle(document.activeElement).appearance === 'base-select'",
      );
      if (picker) await key("Enter", 13);
      await key("End", 35);
      if (picker) {
        await waitFor(`document.activeElement.matches('option[value="/events/${evB}"]')`);
        await key("Enter", 13);
      }
      await waitFor(
        `location.pathname==='/events/${evB}' && document.body.innerText.includes('Guest Module Beta')`,
      );
      await tabTo('a[href="/events/' + evB + '/guests"]');
      await key("Enter", 13);
      await waitFor("document.body.innerText.includes('Confidential Beta Guest')");
      await evaluate("window.releaseSearch()");
      await waitFor("window.searchReturned===true");
      await command("Runtime.evaluate", {
        expression:
          "new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))",
        awaitPromise: true,
      });
      assert.equal(
        await evaluate("window.stale || document.body.innerText.includes('Sokha')"),
        false,
      );
      assert.ok(await evaluate("document.body.innerText.includes('Confidential Beta Guest')"));
      console.log(
        "PASS AT-19 keyboard guest search and navigation, AT-22 delayed search isolated after wedding switch",
      );
    },
    process.env.WGMS_TEST_SESSION_CHROME,
  );
}

export function delayedSearch(list, evB) {
  // Hold an actual search response after reading its bytes so cancellation alone cannot hide stale rendering.
  return `(()=>{
      const original=window.fetch;
      window.fetch=async(...args)=>{
        const response=await original(...args);
        const url=new URL(response.url);
        if(url.pathname==='${list}' && url.searchParams.get('q')==='Sokha'){
          const body=await response.text();
          if(!response.ok || !body.includes('Sokha'))throw Error('Unexpected search result');
          await new Promise(resolve=>{window.releaseSearch=resolve});
          window.searchReturned=true;
          return new Response(body,{headers:response.headers,status:response.status});
        }
        return response;
      };
      window.stale=false;
      new MutationObserver(()=>{
        if(location.pathname.startsWith('/events/${evB}') && document.body.innerText.includes('Sokha'))window.stale=true;
      }).observe(document.body,{subtree:true,childList:true,characterData:true});
    })()`;
}
