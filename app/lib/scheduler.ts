import { runDueCampaigns } from "./campaigns";
import { runDueJourneys } from "./journeys/runner";
import { isLive } from "./outbound-guard";
import { morningConfigured } from "./income/morning";

const globalForScheduler = globalThis as typeof globalThis & {
  __afkarSchedulerStarted?: boolean;
};

// Started as a side effect of the first API request after boot; ticks every
// 30 minutes and each active campaign sends one batch per ~24h.
if (!globalForScheduler.__afkarSchedulerStarted) {
  globalForScheduler.__afkarSchedulerStarted = true;

  const tick = () => {
    runDueCampaigns(24).catch((error) => console.error("Campaign scheduler tick failed:", error));
  };

  setTimeout(tick, 60 * 1000);
  setInterval(tick, 30 * 60 * 1000);

  // A send too big for one batch runs here, not in somebody's browser.
  // It used to be a loop on the screen, which meant a dropped connection
  // or a closed tab stopped a send to thousands half way through — and
  // nobody could tell how far it got. This drains those every minute
  // until the group is done, whoever is or is not watching.
  const drainNow = () => {
    runDueCampaigns(0, "now").catch((error) => console.error("Immediate campaign drain failed:", error));
  };

  setTimeout(drainNow, 15 * 1000);
  setInterval(drainNow, 60 * 1000);

  // تقرير الحملات على تلجرام. بيمشي كل عشر دقايق وبيبعت **بس لما يتغيّر
  // رقم** — وسام سأل «نتأكد إنه عملنا اللي علينا» وقت ما تكون الشاشة
  // مسكّرة، وهاد جوابه بلا ما يفتح إشي.
  const reportTick = () => {
    import("./campaign-watch")
      .then((module) => module.reportActiveCampaigns())
      .catch((error) => console.error("Campaign report tick failed:", error));
  };

  setTimeout(reportTick, 45 * 1000);
  setInterval(reportTick, 10 * 60 * 1000);

  // Journeys tick far more often than campaigns: a step is due at a given hour,
  // and a missed window is reported rather than sent late.
  const journeyTick = () => {
    // A corrected number is looked at first, so the step that failed on
    // the old one goes out on this same tick rather than the next.
    import("./journeys/retry-on-new-number")
      .then((module) => module.reopenFailedSendsOnNewNumbers())
      .then((result) => {
        if (result.reopened) {
          console.log(`Reopened ${result.reopened} failed sends on corrected numbers.`);
        }
      })
      // ورابط الاستمارة كمان: كان خارج هاي القاعدة، فرقم انتصلّح بعد
      // فشل الرابط كان بيضل بلا استمارة للأبد.
      .then(() =>
        import("./journeys/form-link").then((module) => {
          const links = module.reopenFailedFormLinksOnNewNumbers();
          if (links.reopened) {
            console.log(`Reopened ${links.reopened} failed form links on corrected numbers.`);
          }
        })
      )
      .catch((error) => console.error("Retry-on-new-number failed:", error))
      .finally(() => {
        runDueJourneys().catch((error) => console.error("Journey scheduler tick failed:", error));
      });
  };

  setTimeout(journeyTick, 30 * 1000);
  setInterval(journeyTick, 5 * 60 * 1000);

  // Income is pulled from Morning on a slower beat: a paid invoice does not
  // change after the fact, and each one is its own request over there. The
  // first run backfills, so the screen never opens on an empty total.
  const incomeTick = () => {
    if (!morningConfigured()) {
      return;
    }
    import("./income/sync")
      .then((module) => module.syncIncomeAutomatically())
      .then((result) => {
        if (!result.ok) {
          console.error("Income sync failed:", result.error);
        }
      })
      .catch((error) => console.error("Income scheduler tick failed:", error));
  };

  setTimeout(incomeTick, 90 * 1000);
  setInterval(incomeTick, 60 * 60 * 1000);
  console.log("Afkar campaign scheduler started.");

  if (!isLive()) {
    console.log("Outbound disabled - no WhatsApp, SMS or push will leave this process.");
  }
}

export {};
