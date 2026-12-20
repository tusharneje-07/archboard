import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

import { PremiumAuthScreen } from "../../src/features/projects/ProjectScreens";
import { ARCHBOARD_VERSION } from "../../src/version";

describe("release version", () => {
  it("uses the beta date and zero-padded sequence format", () => {
    expect(ARCHBOARD_VERSION).toMatch(/^beta_\d{4}\.(0[1-9]|1[0-2])\.(0[1-9]|[12]\d|3[01])\.v(0[1-9]|[1-9]\d)$/);
  });

  it.skipIf(process.env.GITHUB_REF_TYPE !== "tag")("matches the published release tag", () => {
    expect(process.env.GITHUB_REF_NAME).toBe(ARCHBOARD_VERSION);
  });

  it("displays the canonical version on the unauthenticated screen", () => {
    const html = renderToStaticMarkup(createElement(PremiumAuthScreen, { onStart: vi.fn() }));
    expect(html).toContain(`Version ${ARCHBOARD_VERSION}`);
    expect(html).toContain('class="auth-version"');
  });
});
