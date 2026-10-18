import { describe, expect, it } from "vitest";
import { extractArticle } from "../../src/html/extract-article.js";
import { sourceArticleToIr } from "../../src/html/to-article-ir.js";

const PAGE = `<!DOCTYPE html>
<html>
  <head><title>Casino welcome offer</title></head>
  <body>
    <nav>Home Pricing About the company menu</nav>
    <article>
      <h1>Welcome bonus rules</h1>
      <p>The welcome offer is 100 free spins on the first deposit of 20 euros, and it is available once per household.</p>
      <h2>How to claim</h2>
      <p>Open the cashier and enter the code WELCOME before you confirm the deposit of 20 euros.</p>
      <ul>
        <li>Verify the account</li>
        <li>Deposit 20 euros</li>
      </ul>
      <img src="/hero.png" alt="hero" />
    </article>
    <footer>Copyright footer text that should stay out of the article</footer>
  </body>
</html>`;

describe("extractArticle", () => {
  it("keeps the article text and drops the navigation", () => {
    const article = extractArticle(PAGE, "https://example.com/bonus");
    const text = JSON.stringify(article.blocks);
    expect(text).toContain("Welcome bonus rules");
    expect(text).toContain("100 free spins");
    expect(text).toContain("Verify the account");
    expect(text).not.toContain("Home Pricing");
    expect(text).not.toContain("Copyright footer");
    expect(article.ignoredImages).toBe(1);
    expect(article.blocks.some((block) => block.type === "heading" && block.level === 1)).toBe(true);
    expect(article.blocks.some((block) => block.type === "list" && !block.ordered && block.items.length === 2)).toBe(true);
  });

  it("keeps an H2 that sits in a media_block", () => {
    const article = extractArticle(
      `<!DOCTYPE html><html><body><main>
        <h1>Rolletto</h1>
        <p>Intro paragraph for the casino page.</p>
        <section>
          <div class="media_block left middle"><h2 class="title">Rolletto Promo Code and Bonus Offers</h2></div>
          <h3>Rolletto Welcome Casino Package</h3>
          <p>The welcome package is 100 free spins.</p>
        </section>
      </main></body></html>`,
      "https://example.com/rolletto",
    );
    const headings = article.blocks.filter((block) => block.type === "heading");
    expect(headings.map((block) => (block.type === "heading" ? `H${block.level} ${block.text}` : ""))).toEqual([
      "H1 Rolletto",
      "H2 Rolletto Promo Code and Bonus Offers",
      "H3 Rolletto Welcome Casino Package",
    ]);
  });

  it("uses the hero text as the welcome paragraph", () => {
    const article = extractArticle(
      `<!DOCTYPE html><html><body><main>
        <h1>No KYC Casino Canada</h1>
        <div class="welcome-section-hero__text">Sign up with just an email and get paid in crypto.</div>
        <div class="welcome-section-hero__info">Updated: October 8, 2026</div>
        <h2>Top casinos</h2>
        <p>Nine casinos skip the paperwork at sign-up.</p>
      </main></body></html>`,
      "https://example.com/nokyc",
    );
    expect(article.blocks[1]).toEqual({ type: "paragraph", text: "Sign up with just an email and get paid in crypto." });
    const ir = sourceArticleToIr(article, { sha256: "abc", byteSize: 10, importedAt: "2026-10-18T00:00:00.000Z" });
    expect(ir.welcome.paragraph.type).toBe("paragraph");
    expect(ir.seo.description).toBe("Sign up with just an email and get paid in crypto.");
  });

  it("keeps a casino card name ahead of its bonus", () => {
    const article = extractArticle(
      `<!DOCTYPE html><html><body><main>
        <h1>No KYC Casino Canada</h1>
        <p>Intro paragraph for the ranking.</p>
        <h2>Top casinos</h2>
        <div class="bk_cards_full__item">
          <div class="bk_cards_full__item-title">Winberry</div>
          <span>Welcome Bonus</span>
          <p>425% Up To $3,000 + 675 FS</p>
          <ul><li>Live betting</li></ul>
        </div>
      </main></body></html>`,
      "https://example.com/nokyc",
    );
    const text = article.blocks.map((block) => (block.type === "paragraph" || block.type === "heading" ? block.text : block.type));
    expect(text).toContain("Winberry");
    expect(text.indexOf("Winberry")).toBeLessThan(text.indexOf("425% Up To $3,000 + 675 FS"));
    expect(text).not.toContain("Welcome Bonus");
  });

  it("keeps pros, cons, and FAQ questions that are not real lists or headings", () => {
    const article = extractArticle(
      `<!DOCTYPE html><html><body><main>
        <h1>No KYC Casino Canada</h1>
        <p>Intro paragraph for the ranking.</p>
        <h2>Pros and Cons</h2>
        <div class="pros_cons">
          <p class="title">Pros</p>
          <div class="pros_cons__list">
            <div class="pros_cons__list__elem">Sign-up takes a couple of minutes</div>
            <div class="pros_cons__list__elem">Crypto payouts can clear in minutes</div>
          </div>
          <p class="title">Cons</p>
          <div class="pros_cons__list">
            <div class="pros_cons__list__elem">Most of these casinos are offshore</div>
          </div>
        </div>
        <h2>No KYC Casino FAQ</h2>
        <div class="faq-item">
          <div class="faq-item--question">What is a no verification casino?<div class="faq-item--chevron"></div></div>
          <div class="faq-item--answer">A casino that lets you play before uploading documents.</div>
        </div>
      </main></body></html>`,
      "https://example.com/nokyc",
    );
    const pros = article.blocks.find((block) => block.type === "list" && block.items[0] === "Sign-up takes a couple of minutes");
    expect(pros).toEqual({
      type: "list",
      ordered: false,
      items: ["Sign-up takes a couple of minutes", "Crypto payouts can clear in minutes"],
    });
    expect(article.blocks).toContainEqual({ type: "heading", level: 3, text: "What is a no verification casino?" });
    expect(article.blocks).toContainEqual({
      type: "paragraph",
      text: "A casino that lets you play before uploading documents.",
    });
  });

  it("keeps bold words inside a paragraph", () => {
    const article = extractArticle(
      `<!DOCTYPE html><html><body><main><h1>Bonus</h1><p>The <strong>welcome bonus</strong> is 100 spins.</p></main></body></html>`,
      "https://example.com/bold",
    );
    const paragraph = article.blocks.find((block) => block.type === "paragraph");
    expect(paragraph).toMatchObject({
      type: "paragraph",
      text: "The welcome bonus is 100 spins.",
      runs: [
        { text: "The ", bold: false },
        { text: "welcome bonus", bold: true },
        { text: " is 100 spins.", bold: false },
      ],
    });
  });
});
