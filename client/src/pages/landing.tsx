import { useEffect } from "react";
import { Link } from "wouter";

let kitBootedOnce = false;

/* ─────────────────────────────────────────────────────────
 *  Dealt configuration (tasteskill 2.5.1):
 *  type: software | palette: cool-white-slate | type-pair: bricolage
 *  hero: triptych | nav: nav-mega | footer: footer-columns | close: close-word
 *  rhythm: dark-band | buttons: pill | mark: dots
 *  effects: silk-folds (band), fluted-glass (cards)
 *  moments: pinned-chapters (#pipeline), liquid-type (#statement)
 * ───────────────────────────────────────────────────────── */

const COURSE_ITEMS = [
  { who: "CS301", sub: "Neural Networks · 5 formats", status: "Published", tone: "done" },
  { who: "CS301", sub: "Backprop Notes · 40-cell Braille", status: "Published", tone: "done" },
  { who: "CS301", sub: "TensorFlow Lab · Kokoro Audio", status: "Working", tone: "work" },
  { who: "CS302", sub: "Data Pipelines · High Contrast", status: "Published", tone: "done" },
  { who: "CS302", sub: "ETL Guide · Tier 2 Review", status: "Review", tone: "open" },
] as const;

const FAQ_ITEMS = [
  {
    q: "What file types can teachers upload to AccessEd?",
    a: "Teachers upload PDF, DOCX, and TXT files. AccessEd extracts clean text with pdf-parse or mammoth and preserves originals.",
  },
  {
    q: "How does 40-cell Braille conversion work?",
    a: "Extracted text maps to Unicode Grade 1 Braille wrapped to 40 cells per line in downloadable .brf files.",
  },
  {
    q: "How does Kokoro-82M audio generation work?",
    a: "AccessEd runs Kokoro-82M ONNX voices locally to generate WAV audio alongside synchronized transcripts and speed controls.",
  },
  {
    q: "Do teachers review Tier 2 AI outputs first?",
    a: "Yes. Tier 1 creates transcripts, audio, and high-contrast PDFs automatically, while Tier 2 holds Gemini text for review.",
  },
] as const;

function ArrowIcon() {
  return (
    <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
      <path className="m-arrow__stem" d="M1 6h8" />
      <path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
    </svg>
  );
}

export default function LandingPage() {
  useEffect(() => {
    let active = true;
    let momentsMod: any = null;

    const importPublic = (path: string) =>
      import(/* @vite-ignore */ new URL(path, window.location.origin).href);

    async function bootKit() {
      try {
        const [sys, mot, lay, mom] = await Promise.all([
          importPublic("/assets/system.js"),
          importPublic("/assets/motion/motion.js"),
          importPublic("/assets/layout/layout.js"),
          importPublic("/assets/moments/moments.js"),
        ]);
        if (!active) return;
        momentsMod = mom;
        if (kitBootedOnce) {
          sys.default.init();
        } else {
          kitBootedOnce = true;
        }
        mot.refresh();
        lay.default.init();
        await mom.mountAll(document);
      } catch (err) {
        console.warn("Landing kit init warning:", err);
      }
    }

    bootKit();

    return () => {
      active = false;
      try {
        momentsMod?.unmountAll(document);
      } catch {
        // ignore cleanup error on unmount
      }
    };
  }, []);

  return (
    <>
      <header className="nav">
        <div className="wrap nav__bar">
          <a className="skip-link" href="#top">
            Skip to content
          </a>
          <a className="nav__logo" href="#top">
            <span className="mark" data-mark="dots" aria-hidden="true" />
            AccessEd
          </a>

          <nav className="nav__links" aria-label="Main">
            <div className="nav__item">
              <a className="nav__link" href="#viewer">
                Product{" "}
                <svg className="chev" viewBox="0 0 12 12" aria-hidden="true">
                  <path
                    d="M3 4.5l3 3 3-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
              <div className="nav__menu">
                <div className="wrap grid">
                  <div className="menu-col span-3">
                    <p className="t-label">Outputs</p>
                    <a href="#viewer">
                      Content viewer<span>Original, transcript, and simplified</span>
                    </a>
                    <a href="#pipeline">
                      Braille and audio<span>40-cell .brf and Kokoro TTS</span>
                    </a>
                    <a href="#features">
                      High-contrast PDF<span>Large-print yellow-on-black mode</span>
                    </a>
                  </div>
                  <div className="menu-col span-3">
                    <p className="t-label">Platform</p>
                    <a href="#features">
                      Accessibility profiles<span>Screen reader and extended time</span>
                    </a>
                    <a href="#roles">
                      Role workspaces<span>Student, teacher, and admin views</span>
                    </a>
                    <a href="#faq">
                      Questions<span>Supported files and conversion tiers</span>
                    </a>
                  </div>
                  <Link className="menu-card span-3 start-10" href="/login">
                    <div className="panel" data-fx="fluted-glass" data-fx-seed="19" data-fx-params='{"drift":0}'>
                      <div className="stage stage--fade-br">
                        <div className="at-corner fit" style={{ "--fit-max": "240px" } as React.CSSProperties}>
                          <div className="ui ui-panel ui-checks" data-ui="checklist">
                            <div className="ui-checks__head">
                              <div className="ui-title">CS301 formats</div>
                              <span className="ui-spacer" />
                              <div className="ui-meta">5 of 5</div>
                            </div>
                            <div className="ui-checks__bar">
                              <i style={{ "--k": 1 } as React.CSSProperties} />
                            </div>
                            <ul className="ui-checks__list">
                              <li className="ui-check is-done">
                                <span className="ui-check__box">
                                  <svg viewBox="0 0 16 16"><path d="m4.5 8.2 2.3 2.3 4.7-5" /></svg>
                                </span>
                                <span className="ui-check__label">Grade 1 Braille (.brf)</span>
                              </li>
                              <li className="ui-check is-done">
                                <span className="ui-check__box">
                                  <svg viewBox="0 0 16 16"><path d="m4.5 8.2 2.3 2.3 4.7-5" /></svg>
                                </span>
                                <span className="ui-check__label">Kokoro-82M audio</span>
                              </li>
                            </ul>
                          </div>
                        </div>
                      </div>
                    </div>
                    <span className="t-card">Live workspace demo</span>
                    <span className="t-small muted">Test Student, Teacher, and Admin</span>
                  </Link>
                </div>
              </div>
            </div>
            <div className="nav__item">
              <a className="nav__link" href="#pipeline">
                Pipeline
              </a>
            </div>
            <div className="nav__item">
              <a className="nav__link" href="#roles">
                Workspaces
              </a>
            </div>
            <div className="nav__item">
              <a className="nav__link" href="#faq">
                Questions
              </a>
            </div>
          </nav>

          <div className="nav__actions">
            <Link className="nav__link" href="/pre-login-accessibility">
              Accessibility
            </Link>
            <Link className="btn btn--primary" href="/login">
              Try the app
              <ArrowIcon />
            </Link>
          </div>

          <button className="nav__toggle" type="button" aria-expanded="false" aria-label="Menu">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M2 5h14M2 13h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </header>

      <main id="top">
        {/* 1. HERO (dealt: triptych + bg-dots) */}
        <section className="hero hero--triptych bg-dots" data-enter aria-labelledby="hero-h">
          <div className="wrap">
            <div className="hero-text grid hero__grid">
              <div className="span-3">
                <h1 id="hero-h">Accessible learning for institutes</h1>
                <p className="hero__lead">
                  Upload a PDF, DOCX, or TXT once. AccessEd generates 5 accessible formats automatically.
                </p>
              </div>

              <div
                className="ly-collage span-6 start-4"
                role="img"
                aria-label="Converted course outputs in AccessEd: simplified text, Grade 1 Braille, Kokoro neural audio, accessibility profiles, and teacher review"
              >
                {/* Set 1 */}
                <div className="ly-collage__set is-on">
                  <div className="ly-piece pc-card" style={{ left: "2%", top: "4%", width: "47%" }}>
                    <span className="pc-tag">Grade 6-8 · Simplified</span>
                    <div className="pc-title">Quantum Mechanics Overview</div>
                    <p className="pc-body pc-body--hide-sm">
                      Quantum mechanics studies how atoms behave under discrete energy levels.
                    </p>
                  </div>

                  <div className="ly-piece pc-card" style={{ left: "52%", top: "6%", width: "46%" }}>
                    <span className="pc-tag">Grade 1 · 40-cell .brf</span>
                    <div className="pc-braille" aria-hidden="true">
                      ⠟⠥⠁⠝⠞⠥⠍⠀⠍⠑⠉⠓⠁⠝⠊⠉⠎
                    </div>
                  </div>

                  <div
                    className="ly-piece pc-card pc-card--dark pc-card--corner"
                    style={{ left: "49%", top: "48%", width: "49%", height: "48%" }}
                  >
                    <span className="pc-tag">Kokoro-82M · Neural Audio</span>
                    <div className="pc-title">Lecture 8: Neural Networks</div>
                    <div className="pc-wave" aria-hidden="true">
                      {[0.25, 0.55, 0.85, 0.45, 0.95, 0.65, 0.35, 0.8, 0.5, 0.9, 0.4, 0.65, 0.3, 0.75, 0.55].map(
                        (h, idx) => (
                          <i key={idx} style={{ "--h": h } as React.CSSProperties} />
                        )
                      )}
                    </div>
                    <div className="pc-rows">
                      <div className="pc-row">
                        <span>Voice af_heart</span>
                        <span>1.2x speed</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Set 2 */}
                <div className="ly-collage__set" aria-hidden="true">
                  <div className="ly-piece pc-card" style={{ left: "2%", top: "4%", width: "47%" }}>
                    <span className="pc-tag">Student Profile</span>
                    <div className="pc-title">Aarav Nair · Year 3</div>
                    <div className="pc-rows">
                      <div className="pc-row">
                        <span>Reader</span>
                        <span>NVDA</span>
                      </div>
                      <div className="pc-row">
                        <span>Display</span>
                        <span>Focus 40</span>
                      </div>
                      <div className="pc-row">
                        <span>Exam time</span>
                        <span>2.0x</span>
                      </div>
                    </div>
                  </div>

                  <div className="ly-piece pc-card" style={{ left: "52%", top: "6%", width: "46%" }}>
                    <span className="pc-tag">Voice Navigation</span>
                    <div className="pc-title">"Switch to audio"</div>
                    <p className="pc-body pc-body--hide-sm">Hands-free viewer and dashboard control.</p>
                  </div>

                  <div
                    className="ly-piece pc-card pc-card--dark pc-card--corner"
                    style={{ left: "49%", top: "50%", width: "49%", height: "46%" }}
                  >
                    <span className="pc-tag">Tier 2 Review Queue</span>
                    <div className="pc-title">CS301 Machine Learning</div>
                    <div className="pc-rows">
                      <div className="pc-row">
                        <span>Simplified text</span>
                        <span>Approved</span>
                      </div>
                      <div className="pc-row">
                        <span>Braille (.brf)</span>
                        <span>Ready</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="span-3 start-10 hero__cta">
                <Link className="btn btn--primary" href="/login">
                  Try the app
                  <ArrowIcon />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 2. APP-FRAME (#viewer) */}
        <section className="section" id="viewer" aria-labelledby="viewer-h">
          <div className="wrap">
            <div className="grid">
              <h2 id="viewer-h" className="span-5">
                One AccessEd viewer for all 5 formats. <span className="muted">Switch outputs in place.</span>
              </h2>
              <div className="span-6 start-7 stack-4">
                <p className="t-lead measure">
                  Every uploaded lecture opens in a single reader with original PDF, transcript, Gemini simplified text,
                  Kokoro-82M audio, high-contrast PDF, and 40-cell Braille.
                </p>
                <Link className="link" href="/login">
                  Open the content viewer
                  <ArrowIcon />
                </Link>
              </div>
            </div>

            <div className="ui app fill" role="img" aria-label="AccessEd course content list beside an open lecture document with accessibility status" data-ui-pause-host>
              <div className="app__pane app__pane--list">
                <div className="ui ui-panel ui-win" data-ui="window" data-open="Review" data-work="Working" data-done="Published">
                  <div className="ui-win__bar">
                    <span className="ui-dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="ui-win__crumb">
                      Courses <i>/</i> <b>Content Library</b>
                    </span>
                    <span className="ui-spacer" />
                    <span className="ui-win__search" aria-hidden="true">
                      <svg className="ui-icon" viewBox="0 0 16 16">
                        <circle cx="7" cy="7" r="4.5" />
                        <path d="m10.5 10.5 3 3" />
                      </svg>
                      <span className="ui-win__ph">Filter</span>
                      <span className="ui-kbd">/</span>
                    </span>
                  </div>
                  <div className="ui-win__body">
                    <nav className="ui-win__side" aria-hidden="true">
                      <span className="ui-win__nav is-on">
                        All<em>5</em>
                      </span>
                      <span className="ui-win__nav">
                        Published<em>3</em>
                      </span>
                      <span className="ui-win__nav">
                        Review<em>1</em>
                      </span>
                      <span className="ui-win__label">Courses</span>
                      <span className="ui-win__nav">
                        <span className="ui-win__hash">#</span>CS301
                      </span>
                      <span className="ui-win__nav">
                        <span className="ui-win__hash">#</span>CS302
                      </span>
                    </nav>
                    <div className="ui-win__main">
                      <div className="ui-win__cols" aria-hidden="true">
                        <span>Course</span>
                        <span>Material</span>
                        <span>Status</span>
                        <span>Age</span>
                      </div>
                      <ul className="ui-win__rows">
                        {COURSE_ITEMS.map((item, idx) => (
                          <li className="ui-win__row" data-row key={idx}>
                            <span className="ui-avatar" data-tone={String((idx % 5) + 1)}>
                              {item.who.slice(0, 2)}
                            </span>
                            <span className="ui-win__who">{item.who}</span>
                            <span className="ui-win__sub">{item.sub}</span>
                            <span
                              className={`ui-win__st ${
                                item.tone === "done" ? "is-done" : item.tone === "open" ? "is-you" : ""
                              }`}
                              data-st
                            >
                              {item.status}
                            </span>
                            <span className="ui-win__age">{idx + 1}h</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>

              <div className="app__pane app__pane--open" data-ui-loop>
                <div className="ui ui-doc" data-ui="doc">
                  <article className="ui-doc__page">
                    <div className="ui-doc__label">CS301 · Machine Learning</div>
                    <div className="ui-doc__title">Chapter 5: Backpropagation Notes</div>
                    <div className="ui-doc__text">
                      Backpropagation computes gradients from the output layer back to earlier layers using the{" "}
                      <mark className="ui-doc__mark is-on">chain rule of calculus</mark>.
                    </div>
                    <div className="ui-doc__text">
                      Each weight update moves opposite the gradient multiplied by the{" "}
                      <mark
                        className="ui-doc__mark"
                        data-kind="Braille .brf"
                        data-msg="Formatted into 40-cell Grade 1 Braille lines."
                        data-where="braille.brf · 40 cells"
                      >
                        learning rate parameter
                      </mark>{" "}
                      to reduce loss.
                    </div>
                  </article>
                  <aside className="ui-doc__note ui-panel is-on" aria-live="polite">
                    <div className="ui-doc__kind">
                      <span className="ui-doc__dot" />
                      <span data-doc-kind>Simplified</span>
                    </div>
                    <div className="ui-doc__msg" data-doc-msg>
                      Rewritten at Grade 6-8 level with short sentences.
                    </div>
                    <div className="ui-doc__where" data-doc-where>
                      5 formats · WCAG 2.1 AA
                    </div>
                  </aside>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. PINNED-CHAPTERS MOMENT (#pipeline + bg-band) */}
        <section
          className="section bg-band"
          id="pipeline"
          style={{ "--h": 2 } as React.CSSProperties}
          data-moment="pinned-chapters"
          aria-labelledby="pipeline-h"
        >
          <div className="wrap mo-pc__grid">
            <div className="mo-pc__text">
              <h2 id="pipeline-h">How 1 upload becomes 5 formats</h2>
              <ol className="mo-pc__steps">
                <li className="mo-pc__step">
                  <h3>1. Extract clean source text</h3>
                  <p>
                    AccessEd parses PDF, DOCX, and plain TXT uploads with pdf-parse and mammoth, storing originals on
                    local disk or Azure Blob Storage.
                  </p>
                  <figure className="mo-pc__visual mo-pc__visual--lit">
                    <div className="ui ui-panel pc-stage-card" role="img" aria-label="Step 1 text extraction from Backpropagation_Notes.pdf">
                      <div className="pc-stage-card__head">
                        <span className="pc-stage-card__meta">Step 1 · Extraction</span>
                        <img src="/assets/icons/pdf.svg" alt="" width={18} height={18} loading="lazy" />
                      </div>
                      <h4 className="pc-stage-card__title">Backpropagation_Notes.pdf</h4>
                      <div className="pc-stage-card__rows">
                        <div className="pc-stage-card__row">
                          <span>Parser</span>
                          <span>pdf-parse</span>
                        </div>
                        <div className="pc-stage-card__row">
                          <span>Extracted text</span>
                          <span>8,079 chars</span>
                        </div>
                        <div className="pc-stage-card__row">
                          <span>Storage mirror</span>
                          <span>Azure Blob / Local</span>
                        </div>
                      </div>
                    </div>
                  </figure>
                </li>

                <li className="mo-pc__step">
                  <h3>2. Run Tier 1 and Tier 2 conversion</h3>
                  <p>
                    Tier 1 creates transcripts, high-contrast yellow-on-black PDFs, and Kokoro-82M audio. Tier 2 builds
                    Gemini 1.5 Flash simplifications and 40-cell .brf Braille.
                  </p>
                  <figure className="mo-pc__visual mo-pc__visual--lit">
                    <div className="ui ui-panel pc-stage-card" role="img" aria-label="Step 2 parallel format conversion status">
                      <div className="pc-stage-card__head">
                        <span className="pc-stage-card__meta">Step 2 · Conversion</span>
                        <img src="/assets/icons/audio.svg" alt="" width={18} height={18} loading="lazy" />
                      </div>
                      <h4 className="pc-stage-card__title">Parallel format outputs</h4>
                      <div className="pc-stage-card__rows">
                        <div className="pc-stage-card__row">
                          <span>Transcript + Audio</span>
                          <span>Tier 1 · Complete</span>
                        </div>
                        <div className="pc-stage-card__row">
                          <span>High-contrast PDF</span>
                          <span>Tier 1 · Complete</span>
                        </div>
                        <div className="pc-stage-card__row">
                          <span>Simplified + Braille</span>
                          <span>Tier 2 · Queued</span>
                        </div>
                      </div>
                    </div>
                  </figure>
                </li>

                <li className="mo-pc__step">
                  <h3>3. Review and publish to courses</h3>
                  <p>
                    Teachers approve, reject, or retry Tier 2 outputs in one queue before students open the material in
                    their preferred format.
                  </p>
                  <figure className="mo-pc__visual mo-pc__visual--lit">
                    <div className="ui ui-panel pc-stage-card" role="img" aria-label="Step 3 teacher review queue status">
                      <div className="pc-stage-card__head">
                        <span className="pc-stage-card__meta">Step 3 · Review Queue</span>
                        <img src="/assets/icons/txt.svg" alt="" width={18} height={18} loading="lazy" />
                      </div>
                      <h4 className="pc-stage-card__title">CS301 · Ready for review</h4>
                      <div className="pc-stage-card__rows">
                        <div className="pc-stage-card__row">
                          <span>Simplified text</span>
                          <span>Approved by Prof. Rao</span>
                        </div>
                        <div className="pc-stage-card__row">
                          <span>40-cell .brf Braille</span>
                          <span>Approved by Prof. Rao</span>
                        </div>
                        <div className="pc-stage-card__row">
                          <span>Visibility</span>
                          <span>Published to Div A, B</span>
                        </div>
                      </div>
                    </div>
                  </figure>
                </li>
              </ol>
              <a className="link" href="#features">
                Explore AccessEd course tools
                <ArrowIcon />
              </a>
            </div>
            <div className="mo-pc__visuals" />
          </div>
        </section>

        {/* 4. FEATURES 2x2 (#features, g2, fluted-glass + diagrams) */}
        <section className="section g2" id="features" aria-labelledby="features-h">
          <div className="wrap">
            <div className="group">
              <div className="section-head">
                <h2 id="features-h">
                  Accessible platform tools for every course. <span className="muted">Uploads, audio, profiles, and queues.</span>
                </h2>
              </div>

              <div className="grid">
                <article className="card card--row card--open span-6 m-nolift">
                  <h3>Upload PDF, DOCX, or TXT course files</h3>
                  <p>Teachers upload files directly into a course offering with no reformatting.</p>
                  <div
                    className="panel"
                    data-fx="fluted-glass"
                    data-fx-seed="21"
                    data-fx-params='{"drift":0}'
                  >
                    <div className="stage stage--fade-br">
                      <div className="at-corner wide" style={{ "--w": "680px" } as React.CSSProperties} data-ui-loop>
                        <div className="ui ui-files" data-ui="files" data-reading="Converting {n} of {total}">
                          <div className="ui-files__status">
                            <span className="ui-dot" />
                            <span data-files-status>4 course files processed</span>
                          </div>
                          <ul className="ui-files__grid">
                            <li className="ui-file is-done">
                              <span className="ui-file__icon">
                                <img src="/assets/icons/pdf.svg" alt="" width={20} height={20} loading="lazy" />
                              </span>
                              <span className="ui-file__name">Backpropagation.pdf</span>
                              <span className="ui-file__kind">PDF · 2.4 MB</span>
                              <span className="ui-file__bar">
                                <i />
                              </span>
                              <span className="ui-file__check">
                                <svg viewBox="0 0 16 16" aria-hidden="true">
                                  <path
                                    d="m4.5 8.2 2.3 2.3 4.7-5"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              </span>
                            </li>
                            <li className="ui-file is-done">
                              <span className="ui-file__icon">
                                <img src="/assets/icons/docx.svg" alt="" width={20} height={20} loading="lazy" />
                              </span>
                              <span className="ui-file__name">TensorFlow_Lab.docx</span>
                              <span className="ui-file__kind">DOCX · 1.1 MB</span>
                              <span className="ui-file__bar">
                                <i />
                              </span>
                              <span className="ui-file__check">
                                <svg viewBox="0 0 16 16" aria-hidden="true">
                                  <path
                                    d="m4.5 8.2 2.3 2.3 4.7-5"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              </span>
                            </li>
                            <li className="ui-file is-done">
                              <span className="ui-file__icon">
                                <img src="/assets/icons/txt.svg" alt="" width={20} height={20} loading="lazy" />
                              </span>
                              <span className="ui-file__name">Braille_Output.brf</span>
                              <span className="ui-file__kind">40-cell Braille</span>
                              <span className="ui-file__bar">
                                <i />
                              </span>
                              <span className="ui-file__check">
                                <svg viewBox="0 0 16 16" aria-hidden="true">
                                  <path
                                    d="m4.5 8.2 2.3 2.3 4.7-5"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              </span>
                            </li>
                            <li className="ui-file is-done">
                              <span className="ui-file__icon">
                                <img src="/assets/icons/audio.svg" alt="" width={20} height={20} loading="lazy" />
                              </span>
                              <span className="ui-file__name">Lecture_8_TTS.wav</span>
                              <span className="ui-file__kind">Kokoro-82M</span>
                              <span className="ui-file__bar">
                                <i />
                              </span>
                              <span className="ui-file__check">
                                <svg viewBox="0 0 16 16" aria-hidden="true">
                                  <path
                                    d="m4.5 8.2 2.3 2.3 4.7-5"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              </span>
                            </li>
                          </ul>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>

                <article className="card card--row card--open span-6 m-nolift">
                  <h3>Synthesize 5-speed audio and voice commands</h3>
                  <p>Students play local Kokoro WAV audio or navigate routes by voice.</p>
                  <div
                    className="panel"
                    data-fx="fluted-glass"
                    data-fx-seed="22"
                    data-fx-params='{"drift":0}'
                  >
                    <div className="stage">
                      <div className="at-center" style={{ "--w": "320px" } as React.CSSProperties} data-ui-still>
                        <div className="ui ui-panel ui-voice" data-ui="voice">
                          <div className="ui-voice__top">
                            <span className="ui-chip ui-chip--ink">Kokoro-82M</span>
                            <span className="ui-spacer" />
                            <span className="ui-voice__time" data-voice-time>01:42</span>
                          </div>
                          <div className="ui-voice__orb" data-voice-orb />
                          <div className="ui-voice__who">
                            <span className="ui-voice__name">Voice Navigation</span>
                            <span className="ui-voice__with">CS301 · Neural Networks</span>
                          </div>
                          <div className="ui-voice__cap" data-voice-cap>
                            "Switch to 40-cell Braille output"
                          </div>
                          <div className="ui-voice__bar">
                            <span className="ui-voice__btn" aria-hidden="true">
                              <svg className="ui-icon" viewBox="0 0 16 16">
                                <rect x="6" y="2" width="4" height="8" rx="2" />
                                <path d="M3.5 8a4.5 4.5 0 0 0 9 0M8 12.5V14" />
                              </svg>
                            </span>
                            <span className="ui-voice__wave" aria-hidden="true">
                              <i style={{ "--h": 4 } as React.CSSProperties} />
                              <i style={{ "--h": 7 } as React.CSSProperties} />
                              <i style={{ "--h": 12 } as React.CSSProperties} />
                              <i style={{ "--h": 9 } as React.CSSProperties} />
                              <i style={{ "--h": 16 } as React.CSSProperties} />
                              <i style={{ "--h": 11 } as React.CSSProperties} />
                              <i style={{ "--h": 20 } as React.CSSProperties} />
                              <i style={{ "--h": 14 } as React.CSSProperties} />
                              <i style={{ "--h": 8 } as React.CSSProperties} />
                              <i style={{ "--h": 17 } as React.CSSProperties} />
                              <i style={{ "--h": 12 } as React.CSSProperties} />
                              <i style={{ "--h": 6 } as React.CSSProperties} />
                              <i style={{ "--h": 10 } as React.CSSProperties} />
                              <i style={{ "--h": 18 } as React.CSSProperties} />
                              <i style={{ "--h": 13 } as React.CSSProperties} />
                              <i style={{ "--h": 7 } as React.CSSProperties} />
                              <i style={{ "--h": 15 } as React.CSSProperties} />
                              <i style={{ "--h": 9 } as React.CSSProperties} />
                            </span>
                            <span className="ui-voice__btn ui-voice__end" aria-hidden="true">
                              <svg className="ui-icon" viewBox="0 0 16 16">
                                <path d="M2.2 9.6c3.4-2.6 8.2-2.6 11.6 0l-1.1 1.9-2.5-.9V8.9a7.5 7.5 0 0 0-4.4 0v1.7l-2.5.9z" />
                              </svg>
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              </div>
            </div>

            <div className="grid">
              <article className="card card--row card--open span-6 m-nolift">
                <h3>Apply each student&apos;s accessible profile</h3>
                <p>One accessibility profile configures screen reader hints, font scale, contrast, and exam time.</p>
                <div
                  className="panel"
                  data-fx="fluted-glass"
                  data-fx-seed="23"
                  data-fx-params='{"drift":0}'
                >
                  <div className="stage stage--fade-b">
                    <div
                      className="at-right to-edge"
                      style={{ "--ax": "28px", "--ay": "24px", "--ay-sm": "14px" } as React.CSSProperties}
                      data-ui-still
                    >
                      <div className="ui ui-panel ui-toggles" data-ui="toggles">
                        <div className="ui-head">
                          <div className="ui-title">Student preferences</div>
                          <span className="ui-spacer" />
                          <div className="ui-meta" data-tg-count>
                            3 of 4 on
                          </div>
                        </div>
                        <ul className="ui-toggles__list">
                          <li className="ui-tg">
                            <span className="ui-tg__text">
                              <span className="ui-tg__label">Screen reader mode</span>
                              <span className="ui-tg__sub">NVDA / JAWS ARIA landmarks</span>
                            </span>
                            <button
                              className="ui-switch is-on"
                              type="button"
                              role="switch"
                              aria-checked="true"
                              aria-label="Screen reader mode"
                            >
                              <i />
                            </button>
                          </li>
                          <li className="ui-tg">
                            <span className="ui-tg__text">
                              <span className="ui-tg__label">High-contrast viewer</span>
                              <span className="ui-tg__sub">Large print and dark polarity</span>
                            </span>
                            <button
                              className="ui-switch is-on"
                              type="button"
                              role="switch"
                              aria-checked="true"
                              aria-label="High-contrast viewer"
                            >
                              <i />
                            </button>
                          </li>
                          <li className="ui-tg">
                            <span className="ui-tg__text">
                              <span className="ui-tg__label">Extended exam timer</span>
                              <span className="ui-tg__sub">1.5x to 2.0x assessment multiplier</span>
                            </span>
                            <button
                              className="ui-switch is-on"
                              type="button"
                              role="switch"
                              aria-checked="true"
                              aria-label="Extended exam timer"
                            >
                              <i />
                            </button>
                          </li>
                          <li className="ui-tg">
                            <span className="ui-tg__text">
                              <span className="ui-tg__label">Voice commands</span>
                              <span className="ui-tg__sub">Hands-free playback and routes</span>
                            </span>
                            <button
                              className="ui-switch"
                              type="button"
                              role="switch"
                              aria-checked="false"
                              aria-label="Voice commands"
                            >
                              <i />
                            </button>
                          </li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              </article>

              <article className="card card--row card--open span-6 m-nolift">
                <h3>Review Tier 2 Braille and Gemini text</h3>
                <p>Teachers verify simplified text and linked assessments before modifying or removing files.</p>
                <div
                  className="panel"
                  data-fx="fluted-glass"
                  data-fx-seed="24"
                  data-fx-params='{"drift":0}'
                >
                  <div className="stage">
                    <div
                      className="at-rise fit"
                      style={
                        {
                          "--fit-max": "360px",
                          "--ax": "max(24px, 50% - 180px)",
                          "--ay": "calc(100% - 256px)",
                          "--ay-sm": "14px",
                        } as React.CSSProperties
                      }
                      data-ui-still
                    >
                      <div className="ui ui-panel ui-checks" data-ui="checklist">
                        <div className="ui-checks__head">
                          <div className="ui-title">Conversion verification</div>
                          <span className="ui-spacer" />
                          <div className="ui-meta" data-checks-count>
                            3 of 4
                          </div>
                        </div>
                        <div className="ui-checks__bar">
                          <i data-checks-bar style={{ "--k": 0.75 } as React.CSSProperties} />
                        </div>
                        <ul className="ui-checks__list">
                          <li className="ui-check is-done">
                            <span className="ui-check__box">
                              <svg viewBox="0 0 16 16"><path d="m4.5 8.2 2.3 2.3 4.7-5" /></svg>
                            </span>
                            <span className="ui-check__label">Extract PDF text</span>
                          </li>
                          <li className="ui-check is-done">
                            <span className="ui-check__box">
                              <svg viewBox="0 0 16 16"><path d="m4.5 8.2 2.3 2.3 4.7-5" /></svg>
                            </span>
                            <span className="ui-check__label">Generate Kokoro WAV audio</span>
                          </li>
                          <li className="ui-check is-done">
                            <span className="ui-check__box">
                              <svg viewBox="0 0 16 16"><path d="m4.5 8.2 2.3 2.3 4.7-5" /></svg>
                            </span>
                            <span className="ui-check__label">Approve simplified text</span>
                          </li>
                          <li className="ui-check">
                            <span className="ui-check__box">
                              <svg viewBox="0 0 16 16"><path d="m4.5 8.2 2.3 2.3 4.7-5" /></svg>
                            </span>
                            <span className="ui-check__label">Approve 40-cell Braille</span>
                          </li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* 5. STATEMENT MOMENT (liquid-type) */}
        <section className="section" id="statement" aria-labelledby="statement-h">
          <div className="wrap statement-wrap">
            <h2 id="statement-h" className="statement-type mo-lt__type" data-moment="liquid-type">
              Five accessible formats from one upload
            </h2>
            <p className="t-lead measure">
              WCAG 2.1 AA landmarks · Grade 1 40-cell .brf Braille · Kokoro-82M ONNX audio · Gemini 1.5 Flash
              simplification
            </p>
            <div className="statement-foot">
              <div className="statement-formats" aria-label="Included accessible output formats">
                <span className="statement-format">
                  <img src="/assets/icons/pdf.svg" alt="" width={16} height={16} loading="lazy" />
                  Original &amp; High-Contrast PDF
                </span>
                <span className="statement-format">
                  <img src="/assets/icons/docx.svg" alt="" width={16} height={16} loading="lazy" />
                  Gemini Simplified Text
                </span>
                <span className="statement-format">
                  <img src="/assets/icons/audio.svg" alt="" width={16} height={16} loading="lazy" />
                  Kokoro-82M Neural Audio
                </span>
                <span className="statement-format">
                  <img src="/assets/icons/txt.svg" alt="" width={16} height={16} loading="lazy" />
                  40-cell Grade 1 .brf Braille
                </span>
              </div>
              <dl className="stats">
                <div>
                  <dt>Outputs generated per upload</dt>
                  <dd className="t-stat">5 formats</dd>
                </div>
                <div>
                  <dt>Braille embosser line width</dt>
                  <dd className="t-stat">40 cells</dd>
                </div>
                <div>
                  <dt>Extended assessment timer options</dt>
                  <dd className="t-stat">1.5x–2.0x</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* 6. DARK BAND WORKSPACES (#roles, ground-inverse + silk-folds + hub diagram) */}
        <section
          className="section ground-inverse"
          id="roles"
          style={{ "--hm": 2 } as React.CSSProperties}
          aria-labelledby="roles-h"
        >
          <div className="wrap">
            <div className="grid">
              <div className="span-5 split-col">
                <div className="section-head">
                  <h2 id="roles-h">3 AccessEd institute workspaces</h2>
                  <p className="t-lead muted">
                    Role-based access separates student reading tools, teacher conversion queues, and institute
                    administration.
                  </p>
                </div>
                <ul className="rows">
                  <li>
                    <span className="rows__name">Students</span>
                    <span className="rows__value">8 seeded</span>
                    <p>Switch between 5 formats, adjust TTS speed, use voice commands, and take timed exams.</p>
                  </li>
                  <li>
                    <span className="rows__name">Teachers</span>
                    <span className="rows__value">5 seeded</span>
                    <p>Upload course files, inspect Tier 2 outputs, manage trash, and message students.</p>
                  </li>
                  <li>
                    <span className="rows__name">Admins</span>
                    <span className="rows__value">1 seeded</span>
                    <p>Manage schools, departments, programs, divisions, bulk cohorts, and audit logs.</p>
                  </li>
                </ul>
                <div className="split-col__end">
                  <Link className="link" href="/login">
                    Open workspace login
                    <ArrowIcon />
                  </Link>
                </div>
              </div>

              <div
                className="frame frame--split roles-visual span-6 start-7"
                data-visual
                data-fx="silk-folds"
                data-fx-seed="7"
              >
                <div
                  className="ui ui-panel roles-matrix"
                  role="img"
                  aria-label="Role access across Student, Teacher, and Admin workspaces in AccessEd"
                >
                  <div className="roles-matrix__head">
                    <span className="ui-title">Institute role directory</span>
                    <span className="ui-meta">JWT · RBAC</span>
                  </div>
                  <div className="roles-matrix__rows">
                    <div className="roles-matrix__row">
                      <div className="roles-matrix__role">
                        <img src="/assets/icons/ui-user.svg" alt="" width={18} height={18} loading="lazy" />
                        <div>
                          <div className="roles-matrix__name">Student Workspace</div>
                          <div className="roles-matrix__cap">5-format viewer &amp; timed exams</div>
                        </div>
                      </div>
                      <span className="roles-matrix__tag">Div A, B</span>
                    </div>
                    <div className="roles-matrix__row">
                      <div className="roles-matrix__role">
                        <img src="/assets/icons/ui-file-text.svg" alt="" width={18} height={18} loading="lazy" />
                        <div>
                          <div className="roles-matrix__name">Teacher Workspace</div>
                          <div className="roles-matrix__cap">Uploads, Tier 2 review &amp; trash</div>
                        </div>
                      </div>
                      <span className="roles-matrix__tag">Tier 1 &amp; 2</span>
                    </div>
                    <div className="roles-matrix__row">
                      <div className="roles-matrix__role">
                        <img src="/assets/icons/ui-shield.svg" alt="" width={18} height={18} loading="lazy" />
                        <div>
                          <div className="roles-matrix__name">Admin Workspace</div>
                          <div className="roles-matrix__cap">Hierarchy, bulk CSV &amp; audit logs</div>
                        </div>
                      </div>
                      <span className="roles-matrix__tag">Full scope</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 7. FAQ (#faq) */}
        <section
          className="section"
          id="faq"
          style={{ "--hm": 2 } as React.CSSProperties}
          aria-labelledby="faq-h"
        >
          <div className="wrap">
            <div className="grid">
              <div className="span-5 stack-5">
                <h2 id="faq-h">AccessEd platform questions</h2>
                <p className="t-lead muted measure">
                  Answers on supported uploads, Braille formatting, audio synthesis, and default settings.
                </p>
                <Link className="link" href="/pre-login-accessibility">
                  Configure accessibility defaults
                  <ArrowIcon />
                </Link>
                <div className="panel faq-panel">
                  <div
                    className="ui ui-panel faq-card"
                    role="img"
                    aria-label="Supported input and accessible output formats in AccessEd"
                  >
                    <div className="ui-head">
                      <span className="ui-title">Format coverage</span>
                      <span className="ui-spacer" />
                      <span className="ui-meta">WCAG 2.1 AA</span>
                    </div>
                    <div className="faq-card__grid">
                      <div className="faq-card__item">
                        <img src="/assets/icons/pdf.svg" alt="" width={18} height={18} loading="lazy" />
                        <span>PDF &amp; High Contrast</span>
                      </div>
                      <div className="faq-card__item">
                        <img src="/assets/icons/docx.svg" alt="" width={18} height={18} loading="lazy" />
                        <span>DOCX &amp; Simplified</span>
                      </div>
                      <div className="faq-card__item">
                        <img src="/assets/icons/txt.svg" alt="" width={18} height={18} loading="lazy" />
                        <span>40-cell .brf Braille</span>
                      </div>
                      <div className="faq-card__item">
                        <img src="/assets/icons/audio.svg" alt="" width={18} height={18} loading="lazy" />
                        <span>Kokoro-82M Audio</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="faq span-6 start-7">
                {FAQ_ITEMS.map((item) => (
                  <div className="faq__item" key={item.q}>
                    <h3>{item.q}</h3>
                    <p>{item.a}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 8. CLOSE + FOOTER (close-word + footer-columns) */}
      <footer className="footer closing" id="contact" aria-labelledby="close-h">
        <div className="wrap">
          <div className="closing__cta close--word">
            <div className="section-head section-head--row">
              <h2 id="close-h">Try AccessEd workspaces today</h2>
              <Link className="btn btn--primary" href="/login">
                Try the app
                <ArrowIcon />
              </Link>
            </div>
            <div className="close__word" aria-hidden="true">
              AccessEd
            </div>
          </div>

          <div className="closing__links">
            <div className="grid">
              <div className="span-6 stack-4">
                <a className="nav__logo" href="#top">
                  <span className="mark" data-mark="dots" aria-hidden="true" />
                  AccessEd
                </a>
                <p className="footer__lede">Accessible learning management for institutes.</p>
              </div>

              <div className="span-3 start-7 footer__col">
                <h3>Product</h3>
                <ul>
                  <li>
                    <a href="#viewer">Content viewer</a>
                  </li>
                  <li>
                    <a href="#pipeline">Conversion pipeline</a>
                  </li>
                  <li>
                    <a href="#features">Course features</a>
                  </li>
                  <li>
                    <a href="#faq">Questions</a>
                  </li>
                </ul>
              </div>

              <div className="span-3 footer__col">
                <h3>Workspaces</h3>
                <ul>
                  <li>
                    <a href="#roles">Role directory</a>
                  </li>
                  <li>
                    <Link href="/login">Sign in</Link>
                  </li>
                  <li>
                    <Link href="/pre-login-accessibility">Accessibility setup</Link>
                  </li>
                  <li>
                    <a href="/api/docs">API docs</a>
                  </li>
                </ul>
              </div>
            </div>

            <div className="footer__legal">
              <span>&copy; 2026 AccessEd</span>
              <span className="socials" aria-hidden="true" />
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}
