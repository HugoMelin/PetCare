import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(path, imports = {}, globals = {}) {
  const exports = {};
  const source = ts.transpileModule(
    readFileSync(new URL(path, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  vm.runInNewContext(source, {
    exports,
    URL,
    process: { env: { CLIENT_URL: "https://petcare.example" } },
    require: (name) => {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
    ...globals,
  });
  return exports;
}
const calendar = load("../shared/utils/calendar-day.ts");
const card = load("../server/mails/email-card.ts");
const template = (name) =>
  load(`../server/mails/${name}.ts`, {
    "./email-card": card,
    "../../shared/utils/calendar-day": calendar,
  });
const { verificationEmail } = template("verification-email");
const { resetPasswordEmail } = template("reset-password");
const { passwordChangedEmail } = template("password-changed");
const { feedbackEmail } = template("feedback");
const { communicationEmail } = template("communication");
const { personalReminderEmail } = template("personal-reminder");
const { medicationsReminderEmail } = template("medications-reminder");
const url =
  "https://petcare.example/auth/verify?token=a%2Bb&callbackURL=%2Frappels";

test("all email types render a single branded card with a header and footer", () => {
  const emails = [
    verificationEmail({ verificationUrl: url }),
    resetPasswordEmail({
      clientName: "Camille",
      resetUrl: url,
      expiresInMinutes: 60,
    }),
    passwordChangedEmail({ clientName: "Camille", recoveryUrl: url }),
    feedbackEmail({
      email: "camille@example.test",
      subject: "Suggestion",
      message: "Bonjour",
    }),
    communicationEmail("Nouveautés", "Bonjour"),
    personalReminderEmail({
      title: "Vétérinaire",
      petName: "Oslo",
      clientName: "Camille",
      dateLabel: "Demain",
      notes: "",
    }),
    personalReminderEmail({
      title: "Vétérinaire",
      petName: "Oslo",
      clientName: "Alex",
      dateLabel: "Demain",
      notes: "",
      sharedBy: "Camille",
      sharingNotification: true,
    }),
    medicationsReminderEmail({
      clientName: "Camille",
      petName: "Oslo",
      medications: {
        name: "Bravecto",
        nextDoseDate: "2030-01-01",
        frequencyDays: 90,
      },
      medicationsUrl: "https://petcare.example/medicaments",
    }),
  ];
  for (const html of emails) {
    assert.equal((html.match(/<!doctype html>/g) ?? []).length, 1);
    assert.equal((html.match(/<h1 /g) ?? []).length, 1);
    assert.match(html, /background-color:#269394;border-radius:10px 10px 0 0/);
    assert.match(
      html,
      /background-color:#F9FAFB;border:1px solid #E5E7EB;border-radius:0 0 10px 10px/,
    );
    assert.match(html, /<meta name="viewport"/);
    assert.ok(!html.includes("undefined"));
  }
});

test("authentication emails preserve their complete token URL, fallback link and instructions", () => {
  for (const html of [
    verificationEmail({ verificationUrl: url }),
    resetPasswordEmail({
      clientName: "<Camille>",
      resetUrl: url,
      expiresInMinutes: 60,
    }),
    passwordChangedEmail({ clientName: "<Camille>", recoveryUrl: url }),
  ]) {
    assert.equal(
      (
        html.match(
          /href="https:\/\/petcare.example\/auth\/verify\?token=a%2Bb&amp;callbackURL=%2Frappels"/g,
        ) ?? []
      ).length,
      2,
    );
    assert.doesNotMatch(html, /&amp;amp;|<Camille>/);
    assert.match(html, /Si le bouton ne fonctionne pas/);
  }
  assert.match(
    verificationEmail({ verificationUrl: url }),
    /adresse actuelle reste inchangée/,
  );
  assert.match(
    resetPasswordEmail({ clientName: "", resetUrl: url, expiresInMinutes: 60 }),
    /60 minutes.*une seule fois/,
  );
});

test("card escapes headings and button labels, rejects unsafe URLs and supports emails without a CTA", () => {
  const input = {
    title: "<script>Title</script>",
    heading: "<img src=x>",
    bodyRows: "<tr><td>Message</td></tr>",
  };
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,test",
    "/relative",
    "invalid",
    "",
  ]) {
    const html = card.emailCard({
      ...input,
      action: { label: "<button>", url, showFallbackLink: true },
    });
    assert.doesNotMatch(html, /href=|<script>|<img/);
  }
  const html = card.emailCard({ ...input, action: { label: "<button>", url } });
  assert.match(html, /&lt;button&gt;/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(card.emailCard(input), /href=/);
});

test("feedback keeps its text alternative and reply-to while escaping HTML content", async () => {
  const body = {
    email: "camille@example.test",
    subject: "<subject>",
    message: "Bonjour\r\n<img src=x onerror=alert(1)>",
  };
  let sent;
  const handler = load(
    "../server/api/feedback/send.post.js",
    {
      nodemailer: {
        __esModule: true,
        default: {
          createTransport: () => ({
            verify: async () => {},
            sendMail: async (mail) => {
              sent = mail;
            },
          }),
        },
      },
      "../../mails/feedback": { feedbackEmail },
    },
    {
      defineEventHandler: (fn) => fn,
      readBody: async () => body,
      createError: (value) => Object.assign(new Error(), value),
    },
  ).default;
  await handler({});
  assert.equal(sent.replyTo, body.email);
  assert.ok(sent.text.includes(body.message));
  assert.match(sent.html, /&lt;subject&gt;/);
  assert.match(sent.html, /Bonjour<br>&lt;img/);
  assert.doesNotMatch(sent.html, /<img|onerror="/);
});
