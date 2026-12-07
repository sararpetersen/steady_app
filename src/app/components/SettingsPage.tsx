import { useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { X, ChevronDown, ChevronUp, Eye, EyeOff, LogOut, Trash2, Download, Upload } from "lucide-react";
import { AnimatedCollapse } from "./AnimatedCollapse";
import { IconButton } from "./ui/IconButton";
import { useLang } from "../i18n/LangContext";
import { usePrefersReducedMotion } from "../hooks/usePrefersReducedMotion";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { markPendingPush } from "../lib/sync";
import type { A11ySettings } from "./a11yTypes";
import type { Lang } from "../i18n/translations";
import type { AuthState } from "./AuthPage";
import { APP_NAME, APP_VERSION } from "../version";

interface Props {
  settings: A11ySettings;
  onChange: (s: A11ySettings) => void;
  onClose: () => void;
  onResetOnboarding: () => void;
  onClearData: () => void;
  auth: AuthState | null;
  onSignOut: () => void;
  onAuthUpdate: (newEmail: string, userId: string, justSignedUp?: boolean) => void;
}

// Everything that counts as "your data" for export/import and delete — mirrors clearAllData in App.tsx.
const EXPORT_KEYS = [
  "steady-tasks",
  "steady-task-nextid",
  "steady-tasks-date",
  "steady-habits-v2",
  "steady-routines-custom",
  "steady-routines-done",
  "steady-routines-done-date",
  "steady-routines-nextid",
  "steady-notes",
  "steady-notes-nextid",
  "steady-important-dates",
  "steady-date-reminders-enabled",
  "steady-mood-history",
  "steady-profile",
  "steady-profile-photo",
  "steady-growth-celebrated-date",
  "steady-focus-sessions",
  "steady-meal-guide-items-v3",
  "steady-meal-guide-next-id-v3",
];

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 style={{ fontWeight: 700, fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--green-text)", marginBottom: 8, lineHeight: 1.5 }}>
      {children}
    </h3>
  );
}

function ToggleRow({ label, description, value, onChange, disabled }: {
  label: string; description?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <button
      // aria-disabled rather than disabled: a locked row stays reachable by keyboard, so
      // screen readers can still read the description explaining why it's locked.
      onClick={() => { if (!disabled) onChange(!value); }}
      aria-disabled={disabled || undefined}
      className={`w-full flex items-center justify-between rounded-xl px-4 py-3 border-2 ${disabled ? "" : "hover:opacity-85"}`}
      style={{
        backgroundColor: value ? "var(--green-bg)" : "var(--surface-1)",
        borderColor: value ? "var(--primary)" : "transparent",
        transition: "all 0.15s",
        cursor: disabled ? "default" : undefined,
      }}
      aria-pressed={value}
    >
      <div className="flex-1 mr-4 text-left">
        <p className="text-foreground" style={{ fontWeight: 600 }}>{label}</p>
        {description && <p className="text-muted-foreground" style={{ fontSize: "0.82rem" }}>{description}</p>}
      </div>
      <div className="flex-shrink-0 rounded-full relative" style={{ width: 44, height: 24, backgroundColor: value ? "var(--primary)" : "var(--toggle-track-off)" }}>
        <div
          className="absolute top-1 rounded-full"
          style={{
            width: 16,
            height: 16,
            left: value ? 24 : 4,
            // White reads fine against --toggle-track-off, but dark mode's --primary is a
            // light mint that a plain white knob nearly disappears against (1.9:1) — same
            // fix as the checkmark icons, just for the ON track instead of the OFF one.
            backgroundColor: value ? "var(--primary-foreground)" : "#ffffff",
            transition: "left 0.2s, background-color 0.15s",
          }}
        />
      </div>
    </button>
  );
}

function OptionRow<V extends string>({ label, options, value, onChange, stacked }: {
  label: string;
  options: { value: V; label: string }[];
  value: V;
  onChange: (v: V) => void;
  stacked?: boolean;
}) {
  const btn = (opt: { value: V; label: string }) => (
    <button
      key={opt.value}
      onClick={() => onChange(opt.value)}
      className={`rounded-lg border-2 hover:opacity-85${stacked ? " w-full px-4 py-2.5 text-left" : " px-4 py-2.5"}`}
      style={{
        borderColor: value === opt.value ? "var(--primary)" : "transparent",
        backgroundColor: value === opt.value ? "var(--green-bg)" : "var(--surface-1)",
        color: value === opt.value ? "var(--green-text)" : "var(--foreground)",
        fontWeight: value === opt.value ? 700 : 500,
        fontSize: "14px",
        transition: "all 0.15s",
        whiteSpace: stacked ? "normal" : "nowrap",
      }}
      aria-pressed={value === opt.value}
    >
      {opt.label}
    </button>
  );

  if (stacked) {
    return (
      <div className="py-1 space-y-1.5">
        <span className="text-foreground" style={{ fontWeight: 600, display: "block", marginBottom: 6 }}>{label}</span>
        {options.map(btn)}
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-x-3 gap-y-2 py-1 flex-wrap">
      <span className="text-foreground" style={{ fontWeight: 600 }}>{label}</span>
      <div className="flex gap-1.5">
        {options.map(btn)}
      </div>
    </div>
  );
}

function AccountSection({ auth, onSignOut, onAuthUpdate, onClearData }: {
  auth: AuthState | null;
  onSignOut: () => void;
  onAuthUpdate: (newEmail: string, userId: string, justSignedUp?: boolean) => void;
  onClearData: () => void;
}) {
  const t = useLang();
  const a = t.account;
  const s = t.settings;

  const [emailOpen, setEmailOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleted, setDeleted] = useState(false);

  const handleDelete = () => {
    onClearData();
    setConfirmDelete(false);
    setDeleted(true);
  };

  const [newEmail, setNewEmail] = useState("");
  const [verifyPw, setVerifyPw] = useState("");
  const [emailError, setEmailError] = useState("");
  const [emailSaved, setEmailSaved] = useState(false);

  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwError, setPwError] = useState("");
  const [pwSaved, setPwSaved] = useState(false);

  const isGuest = !auth || auth.isGuest;

  const saveEmail = async () => {
    setEmailError("");
    if (!newEmail.trim()) { setEmailError(a.emailRequired); return; }
    const { error: verifyError } = await supabase.auth.signInWithPassword({ email: auth!.email, password: verifyPw });
    if (verifyError) { setEmailError(a.wrongPassword); return; }
    const { data, error } = await supabase.auth.updateUser({ email: newEmail.toLowerCase() });
    if (error) { setEmailError(error.message === "User already registered" ? a.emailInUse : error.message); return; }
    onAuthUpdate(newEmail.toLowerCase(), data.user!.id);
    setEmailOpen(false);
    setNewEmail("");
    setVerifyPw("");
    setEmailSaved(true);
    setTimeout(() => setEmailSaved(false), 2500);
  };

  const savePassword = async () => {
    setPwError("");
    const { error: verifyError } = await supabase.auth.signInWithPassword({ email: auth!.email, password: currentPw });
    if (verifyError) { setPwError(a.wrongPassword); return; }
    if (newPw.length < 6) { setPwError(a.passwordTooShort); return; }
    if (newPw !== confirmPw) { setPwError(a.passwordsNoMatch); return; }
    const { error } = await supabase.auth.updateUser({ password: newPw });
    if (error) { setPwError(error.message); return; }
    setPwOpen(false);
    setCurrentPw(""); setNewPw(""); setConfirmPw("");
    setPwSaved(true);
    setTimeout(() => setPwSaved(false), 2500);
  };

  const inputCls = "w-full rounded-xl px-4 py-2.5 border border-border bg-input-background text-foreground placeholder:text-muted-foreground outline-none focus:border-primary";
  const inputStyle = { fontSize: "0.9rem", transition: "border-color 0.15s" };

  // ── Guest: inline sign-up form ──────────────────────────────────────
  const [signUpEmail, setSignUpEmail] = useState("");
  const [signUpPw, setSignUpPw] = useState("");
  const [signUpConfirm, setSignUpConfirm] = useState("");
  const [signUpShowPw, setSignUpShowPw] = useState(false);
  const [signUpError, setSignUpError] = useState("");

  const registerFromGuest = async () => {
    setSignUpError("");
    if (!signUpEmail.trim()) { setSignUpError(a.emailRequired); return; }
    if (signUpPw.length < 6) { setSignUpError(a.passwordTooShort); return; }
    if (signUpPw !== signUpConfirm) { setSignUpError(a.passwordsNoMatch); return; }
    const { data, error } = await supabase.auth.signUp({ email: signUpEmail.toLowerCase(), password: signUpPw });
    if (error) { setSignUpError(error.message === "User already registered" ? a.emailInUse : error.message); return; }
    if (!data.user || !data.session) { setSignUpError(t.auth.confirmEmail); return; }
    onAuthUpdate(data.session.user.email ?? signUpEmail.toLowerCase(), data.session.user.id, true);
  };

  if (isGuest) {
    return (
      <div className="space-y-3">
        <p className="text-muted-foreground" style={{ fontSize: "0.88rem" }}>{a.guestNote}</p>

        {/* Email */}
        <div>
          <label htmlFor="settings-signup-email" style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: 5, color: "var(--foreground)" }}>
            {a.emailLabel}
          </label>
          <input
            id="settings-signup-email"
            type="email"
            value={signUpEmail}
            onChange={(e) => setSignUpEmail(e.target.value)}
            placeholder="you@example.com"
            className={inputCls}
            style={inputStyle}
            autoComplete="email"
          />
        </div>

        {/* Password */}
        <div>
          <label htmlFor="settings-signup-password" style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: 5, color: "var(--foreground)" }}>
            {a.newPasswordLabel}
          </label>
          <div className="relative">
            <input
              id="settings-signup-password"
              type={signUpShowPw ? "text" : "password"}
              value={signUpPw}
              onChange={(e) => setSignUpPw(e.target.value)}
              placeholder={t.auth.passwordPlaceholder}
              className={inputCls}
              style={{ ...inputStyle, paddingRight: "2.5rem" }}
              autoComplete="new-password"
            />
            <IconButton
              type="button"
              size="md"
              onClick={() => setSignUpShowPw((v) => !v)}
              className="absolute right-1 top-1/2 -translate-y-1/2"
              aria-label={signUpShowPw ? t.common.hidePassword : t.common.showPassword}
            >
              {signUpShowPw ? <EyeOff size={15} /> : <Eye size={15} />}
            </IconButton>
          </div>
        </div>

        {/* Confirm */}
        <div>
          <label htmlFor="settings-signup-confirm" style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: 5, color: "var(--foreground)" }}>
            {a.confirmNewPasswordLabel}
          </label>
          <input
            id="settings-signup-confirm"
            type={signUpShowPw ? "text" : "password"}
            value={signUpConfirm}
            onChange={(e) => setSignUpConfirm(e.target.value)}
            placeholder={t.auth.confirmPasswordPlaceholder}
            className={inputCls}
            style={inputStyle}
            autoComplete="new-password"
          />
        </div>

        {signUpError && (
          <p role="alert" className="rounded-xl px-3 py-2" style={{ backgroundColor: "var(--destructive-bg)", color: "var(--destructive)", fontSize: "0.82rem", fontWeight: 600 }}>
            {signUpError}
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            onClick={registerFromGuest}
            className="flex-1 rounded-xl px-4 py-3 bg-primary text-primary-foreground hover:opacity-90 text-center whitespace-nowrap"
            style={{ fontWeight: 700, transition: "opacity 0.15s" }}
          >
            {a.createAccount}
          </button>
          <button
            onClick={onSignOut}
            className="flex-1 rounded-xl px-4 py-3 border border-border text-foreground hover:bg-muted text-center whitespace-nowrap"
            style={{ fontWeight: 600, transition: "background-color 0.15s" }}
          >
            {a.signOut}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Current email display */}
      <div className="rounded-xl px-4 py-3" style={{ backgroundColor: "var(--surface-1)" }}>
        <p className="text-muted-foreground" style={{ fontSize: "0.78rem", fontWeight: 600, marginBottom: 2 }}>{a.emailLabel}</p>
        <p className="text-foreground" style={{ fontWeight: 600 }}>{auth!.email}</p>
      </div>

      {/* Change email */}
      <div className="rounded-xl border border-border overflow-hidden">
        <button
          onClick={() => { setEmailOpen((o) => !o); setEmailError(""); }}
          className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted text-left"
          style={{ transition: "background-color 0.15s" }}
        >
          <span className="text-foreground" style={{ fontWeight: 600 }}>{emailSaved ? a.saved : a.changeEmail}</span>
          {emailOpen ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
        </button>
        <AnimatedCollapse open={emailOpen}>
          <div className="px-4 pb-4 space-y-3 border-t border-border" style={{ paddingTop: 12 }}>
            <div>
              <label htmlFor="settings-new-email" style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: 5, color: "var(--foreground)" }}>{a.newEmailLabel}</label>
              <input id="settings-new-email" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder={a.newEmailPlaceholder} className={inputCls} style={inputStyle} />
            </div>
            <div>
              <label htmlFor="settings-verify-password" style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: 5, color: "var(--foreground)" }}>{a.verifyPasswordLabel}</label>
              <input id="settings-verify-password" type="password" value={verifyPw} onChange={(e) => setVerifyPw(e.target.value)} placeholder="••••••" className={inputCls} style={inputStyle} autoComplete="current-password" />
            </div>
            {emailError && <p role="alert" style={{ color: "var(--destructive)", fontSize: "0.82rem", fontWeight: 600 }}>{emailError}</p>}
            <div className="flex gap-2">
              <button onClick={saveEmail} className="rounded-xl px-5 py-2.5 bg-primary text-primary-foreground hover:opacity-90" style={{ fontWeight: 700, fontSize: "0.88rem", transition: "opacity 0.15s" }}>{a.save}</button>
              <button onClick={() => setEmailOpen(false)} className="rounded-xl px-4 py-2.5 border border-border text-foreground hover:bg-muted" style={{ fontWeight: 600, fontSize: "0.88rem", transition: "background-color 0.15s" }}>{a.cancel}</button>
            </div>
          </div>
        </AnimatedCollapse>
      </div>

      {/* Change password */}
      <div className="rounded-xl border border-border overflow-hidden">
        <button
          onClick={() => { setPwOpen((o) => !o); setPwError(""); }}
          className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted text-left"
          style={{ transition: "background-color 0.15s" }}
        >
          <span className="text-foreground" style={{ fontWeight: 600 }}>{pwSaved ? a.saved : a.changePassword}</span>
          {pwOpen ? <ChevronUp size={16} className="text-muted-foreground" /> : <ChevronDown size={16} className="text-muted-foreground" />}
        </button>
        <AnimatedCollapse open={pwOpen}>
          <div className="px-4 pb-4 space-y-3 border-t border-border" style={{ paddingTop: 12 }}>
            {[
              { label: a.currentPasswordLabel, value: currentPw, set: setCurrentPw, autocomplete: "current-password" },
              { label: a.newPasswordLabel, value: newPw, set: setNewPw, autocomplete: "new-password" },
              { label: a.confirmNewPasswordLabel, value: confirmPw, set: setConfirmPw, autocomplete: "new-password" },
            ].map(({ label, value, set, autocomplete }, i) => (
              <div key={label}>
                <label htmlFor={`settings-change-pw-${i}`} style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: 5, color: "var(--foreground)" }}>{label}</label>
                <input id={`settings-change-pw-${i}`} type="password" value={value} onChange={(e) => set(e.target.value)} placeholder="••••••" className={inputCls} style={inputStyle} autoComplete={autocomplete} />
              </div>
            ))}
            {pwError && <p role="alert" style={{ color: "var(--destructive)", fontSize: "0.82rem", fontWeight: 600 }}>{pwError}</p>}
            <div className="flex gap-2">
              <button onClick={savePassword} className="rounded-xl px-5 py-2.5 bg-primary text-primary-foreground hover:opacity-90" style={{ fontWeight: 700, fontSize: "0.88rem", transition: "opacity 0.15s" }}>{a.save}</button>
              <button onClick={() => setPwOpen(false)} className="rounded-xl px-4 py-2.5 border border-border text-foreground hover:bg-muted" style={{ fontWeight: 600, fontSize: "0.88rem", transition: "background-color 0.15s" }}>{a.cancel}</button>
            </div>
          </div>
        </AnimatedCollapse>
      </div>

      {/* Sign out + delete data */}
      <div className="pt-1 flex items-center gap-1 flex-wrap">
        <button
          onClick={onSignOut}
          className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-muted-foreground hover:text-foreground hover:bg-muted"
          style={{ fontSize: "0.88rem", fontWeight: 600, transition: "all 0.15s" }}
        >
          <LogOut size={15} />
          {a.signOut}
        </button>
        {!confirmDelete && !deleted && (
          <button
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-muted-foreground hover:text-destructive hover:bg-muted"
            style={{ fontSize: "0.88rem", fontWeight: 600, transition: "all 0.15s" }}
          >
            <Trash2 size={15} />
            {s.clearData}
          </button>
        )}
      </div>

      {confirmDelete && (
        <div className="rounded-xl p-4 border-2" style={{ borderColor: "var(--destructive)", backgroundColor: "var(--surface-1)" }}>
          <p className="text-foreground mb-3" style={{ fontSize: "0.9rem" }}>{s.clearConfirm}</p>
          <div className="flex gap-2">
            <button onClick={handleDelete} className="rounded-xl px-5 py-2 hover:opacity-85" style={{ backgroundColor: "var(--destructive)", color: "var(--destructive-foreground)", fontWeight: 700, transition: "opacity 0.15s" }}>
              {s.clearYes}
            </button>
            <button onClick={() => setConfirmDelete(false)} className="rounded-xl px-5 py-2 border border-border text-foreground hover:bg-muted" style={{ fontWeight: 600, transition: "background-color 0.15s" }}>
              {s.clearNo}
            </button>
          </div>
        </div>
      )}

      {deleted && (
        <p className="text-primary text-center" style={{ fontWeight: 600 }}>{s.dataCleared}</p>
      )}
    </div>
  );
}

export function SettingsPage({ settings, onChange, onClose, onResetOnboarding, onClearData, auth, onSignOut, onAuthUpdate }: Props) {
  const t = useLang();
  const s = t.settings;
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const privacyTrapRef = useFocusTrap<HTMLDivElement>(privacyOpen);
  const [importError, setImportError] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const deviceReducesMotion = usePrefersReducedMotion();
  const update = (patch: Partial<A11ySettings>) => onChange({ ...settings, ...patch });

  const exportData = () => {
    const data: Record<string, unknown> = {};
    EXPORT_KEYS.forEach((key) => {
      const raw = localStorage.getItem(key);
      if (raw === null) return;
      try { data[key] = JSON.parse(raw); } catch { data[key] = raw; }
    });
    const blob = new Blob([JSON.stringify({ app: APP_NAME, exportedAt: new Date().toISOString(), data }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `steady-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importData = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportError(false);
    try {
      const parsed = JSON.parse(await file.text());
      const data = parsed?.data && typeof parsed.data === "object" ? parsed.data : parsed;
      let wrote = false;
      for (const key of EXPORT_KEYS) {
        if (key in data) {
          localStorage.setItem(key, JSON.stringify(data[key]));
          wrote = true;
        }
      }
      if (!wrote) throw new Error("no recognizable data");
      // Raw writes (this needs to set several keys as one batch before reloading, not
      // through useLocalStorage's setter), so mark this explicitly — otherwise an import
      // has no pending-push protection and a stale pull could silently undo it.
      markPendingPush();
      window.location.reload();
    } catch {
      setImportError(true);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-foreground" style={{ fontFamily: "var(--app-font-heading, Nunito)" }}>{s.title}</h2>
        <button onClick={onClose} className="rounded-xl p-3 hover:bg-muted" style={{ transition: "background-color 0.15s" }} aria-label={s.close}>
          <X size={20} className="text-foreground" />
        </button>
      </div>

      {/* Account */}
      <div className="steady-card bg-card rounded-2xl p-5 border border-border space-y-3">
        <SectionHeading>{s.sections.account}</SectionHeading>
        <AccountSection auth={auth} onSignOut={onSignOut} onAuthUpdate={onAuthUpdate} onClearData={onClearData} />
      </div>

      {/* Appearance */}
      <div className="steady-card bg-card rounded-2xl p-5 border border-border space-y-3">
        <SectionHeading>{s.sections.appearance}</SectionHeading>
        <ToggleRow label={s.darkMode.label} description={s.darkMode.description} value={settings.darkMode} onChange={(v) => update({ darkMode: v })} />
        <OptionRow
          label={s.fontSize.label}
          value={settings.fontSize}
          onChange={(v) => update({ fontSize: v })}
          options={[
            { value: "normal", label: s.fontSize.normal },
            { value: "large", label: s.fontSize.large },
          ]}
        />
      </div>

      {/* Readability */}
      <div className="steady-card bg-card rounded-2xl p-5 border border-border space-y-3">
        <SectionHeading>{s.sections.readability}</SectionHeading>
        <OptionRow
          label={s.font.label}
          value={settings.font}
          onChange={(v) => update({ font: v })}
          options={[
            { value: "standard", label: s.font.standard },
            { value: "readable", label: s.font.readable },
          ]}
          stacked
        />
        <OptionRow
          label={s.lineSpacing.label}
          value={settings.lineSpacing}
          onChange={(v) => update({ lineSpacing: v })}
          options={[
            { value: "normal", label: s.lineSpacing.normal },
            { value: "spacious", label: s.lineSpacing.spacious },
          ]}
        />
        <ToggleRow
          label={s.reduceMotion.label}
          description={deviceReducesMotion ? s.reduceMotion.deviceNote : s.reduceMotion.description}
          value={settings.reduceMotion || deviceReducesMotion}
          onChange={(v) => update({ reduceMotion: v })}
          disabled={deviceReducesMotion}
        />
        <ToggleRow label={s.highContrast.label} description={s.highContrast.description} value={settings.highContrast} onChange={(v) => update({ highContrast: v })} />
      </div>

      {/* Language */}
      <div className="steady-card bg-card rounded-2xl p-5 border border-border space-y-3">
        <SectionHeading>{s.sections.language}</SectionHeading>
        <div className="flex flex-wrap gap-3">
          {(["en", "da"] as Lang[]).map((lang) => (
            <button
              key={lang}
              onClick={() => update({ language: lang })}
              className="flex items-center gap-3 rounded-xl px-4 py-3 border-2 hover:opacity-85"
              style={{
                borderColor: settings.language === lang ? "var(--primary)" : "var(--border)",
                backgroundColor: settings.language === lang ? "var(--green-bg)" : "var(--surface-1)",
                transition: "all 0.15s",
              }}
              aria-pressed={settings.language === lang}
            >
              <span style={{ fontSize: "1.4rem" }}>{lang === "en" ? "🇬🇧" : "🇩🇰"}</span>
              <span className="text-foreground" style={{ fontWeight: settings.language === lang ? 700 : 500 }}>
                {lang === "en" ? "English" : "Dansk"}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Data & Privacy */}
      <div className="steady-card bg-card rounded-2xl p-5 border border-border space-y-3">
        <SectionHeading>{s.sections.data}</SectionHeading>

        <p className="text-muted-foreground" style={{ fontSize: "0.85rem", lineHeight: 1.6 }}>{s.privacy}</p>
        <button
          onClick={() => setPrivacyOpen(true)}
          className="text-left hover:opacity-70"
          style={{ color: "var(--green-text)", fontSize: "0.85rem", fontWeight: 600, transition: "opacity 0.15s" }}
        >
          {s.privacyLink} →
        </button>

        <button
          onClick={onResetOnboarding}
          className="w-full rounded-xl px-4 py-3 border border-border text-foreground hover:bg-muted text-center"
          style={{ fontWeight: 600, transition: "background-color 0.15s" }}
        >
          {s.resetOnboarding}
        </button>

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            onClick={exportData}
            className="flex-1 flex items-center justify-center gap-2 rounded-xl px-4 py-3 border border-border text-foreground hover:bg-muted text-center whitespace-nowrap"
            style={{ fontWeight: 600, transition: "background-color 0.15s" }}
          >
            <Download size={16} />
            {s.exportData}
          </button>
          <button
            onClick={() => importInputRef.current?.click()}
            className="flex-1 flex items-center justify-center gap-2 rounded-xl px-4 py-3 border border-border text-foreground hover:bg-muted text-center whitespace-nowrap"
            style={{ fontWeight: 600, transition: "background-color 0.15s" }}
          >
            <Upload size={16} />
            {s.importData}
          </button>
          <input ref={importInputRef} type="file" accept="application/json" onChange={importData} className="hidden" />
        </div>
        {importError && (
          <p role="alert" style={{ color: "var(--destructive)", fontSize: "0.82rem", fontWeight: 600 }}>{s.importError}</p>
        )}

        <p className="text-center text-muted-foreground" style={{ fontSize: "0.78rem", paddingTop: 8 }}>
          {APP_NAME} v{APP_VERSION}
        </p>
      </div>

      {/* Privacy policy modal */}
      {privacyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
          style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
          onClick={(e) => { if (e.target === e.currentTarget) setPrivacyOpen(false); }}
        >
          <div
            ref={privacyTrapRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="privacy-dialog-title"
            className="w-full max-w-lg rounded-2xl border border-border flex flex-col steady-modal-dialog"
            style={{ backgroundColor: "var(--card)" }}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
              <div>
                <h3 id="privacy-dialog-title" className="text-foreground" style={{ fontFamily: "var(--app-font-heading, Nunito)" }}>{s.privacyPolicy.title}</h3>
                <p className="text-muted-foreground" style={{ fontSize: "0.78rem", marginTop: 2 }}>{s.privacyPolicy.lastUpdated}</p>
              </div>
              <button
                onClick={() => setPrivacyOpen(false)}
                className="rounded-xl p-3 hover:bg-muted"
                style={{ transition: "background-color 0.15s" }}
                aria-label={s.closePrivacyPolicy}
              >
                <X size={20} className="text-foreground" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-5 space-y-5">
              {s.privacyPolicy.sections.map((section) => (
                <div key={section.heading}>
                  <p className="text-foreground mb-1" style={{ fontWeight: 700, fontSize: "0.9rem" }}>{section.heading}</p>
                  <p className="text-muted-foreground" style={{ fontSize: "0.875rem", lineHeight: 1.7 }}>{section.body}</p>
                  {"website" in section && "email" in section && (
                    <div className="mt-2 flex flex-col items-start gap-1" style={{ fontSize: "0.875rem" }}>
                      <a
                        href={section.website}
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary hover:underline break-all"
                      >
                        {section.website}
                      </a>
                      <a href={`mailto:${section.email}`} className="text-primary hover:underline break-all">
                        {section.email}
                      </a>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
