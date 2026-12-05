"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type {
  AuthenticatedUser,
  OtpChannel,
  WhatsAppLinkRequestResponse,
} from "@smartcampus/contracts";
import {
  fetchCurrentUser,
  requestWhatsAppOtp,
  unlinkWhatsApp,
  updateProfilePrivacy,
  verifyWhatsAppOtp,
} from "../../../lib/api";
import { COUNTRY_CODES, type CountryCodeOption } from "../../../lib/country-codes";

export default function WhatsAppLinkingPage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCountry, setSelectedCountry] = useState<CountryCodeOption>(COUNTRY_CODES[0]!);
  const [countryDropdownOpen, setCountryDropdownOpen] = useState(false);
  const [countrySearch, setCountrySearch] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [channel, setChannel] = useState<OtpChannel>("whatsapp");
  const [challenge, setChallenge] = useState<WhatsAppLinkRequestResponse | null>(null);
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);

  async function refreshUser() {
    setLoading(true);
    const res = await fetchCurrentUser();
    setUser(res.ok ? res.data.user : null);
    setLoading(false);
  }

  useEffect(() => {
    void refreshUser();
  }, []);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setCountryDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return COUNTRY_CODES;
    return COUNTRY_CODES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.dialCode.toLowerCase().includes(q) ||
        c.iso.toLowerCase().includes(q),
    );
  }, [countrySearch]);

  function buildE164Phone(): string {
    const trimmed = phoneNumber.trim().replace(/[\s\-().]/g, "");
    if (trimmed.startsWith("+")) {
      return trimmed;
    }
    const localDigits = trimmed.replace(/^0+/, "").replace(/\D/g, "");
    return `${selectedCountry.dialCode}${localDigits}`;
  }

  async function handleRequestOtp(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const fullNumber = buildE164Phone();
    const res = await requestWhatsAppOtp(fullNumber, channel);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setChallenge(res.data);
    setMessage(`OTP sent via ${res.data.channel.toUpperCase()} to ${res.data.phoneE164}.`);
  }

  async function handleVerifyOtp(event: FormEvent) {
    event.preventDefault();
    if (!challenge) return;
    setError(null);
    setMessage(null);
    const res = await verifyWhatsAppOtp(challenge.verificationId, otp);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setChallenge(null);
    setOtp("");
    setPhoneNumber("");
    setMessage(`Linked ${res.data.account.phoneE164} successfully.`);
    await refreshUser();
  }

  async function handleUnlink() {
    setError(null);
    setMessage(null);
    const res = await unlinkWhatsApp();
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setMessage(`Unlinked ${res.data.phoneE164}.`);
    await refreshUser();
  }

  async function handlePrivacyToggle(nextPublic: boolean) {
    setError(null);
    setMessage(null);
    const res = await updateProfilePrivacy(nextPublic);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setMessage(
      nextPublic
        ? "Profile visibility set to Public (anyone in your class can view it)."
        : "Profile visibility set to Private (hidden from CR; visible only to Teacher, HOD, and Admin).",
    );
    await refreshUser();
  }

  if (loading) {
    return <p className="muted">Loading WhatsApp settings...</p>;
  }

  if (!user) {
    return (
      <section className="card stack">
        <h1 className="card__title">Sign in required</h1>
        <p className="muted">
          Use the Sign In button in the top-right corner to link your WhatsApp number for campus
          reminders.
        </p>
      </section>
    );
  }

  return (
    <div className="stack">
      <section className="card stack">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h2 className="card__title" style={{ margin: 0 }}>
              Profile Privacy
            </h2>
            <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.86rem" }}>
              {user.isProfilePublic !== false
                ? "Public: Anyone can view your profile."
                : "Private: Hidden from CR; only your Teacher, HOD, and Admin can view your details."}
            </p>
          </div>
          <div className="row" style={{ gap: "8px" }}>
            <button
              type="button"
              className={`btn ${user.isProfilePublic !== false ? "sc-btn-primary" : "btn--secondary"}`}
              onClick={() => handlePrivacyToggle(true)}
            >
              Public
            </button>
            <button
              type="button"
              className={`btn ${user.isProfilePublic === false ? "sc-btn-primary" : "btn--secondary"}`}
              onClick={() => handlePrivacyToggle(false)}
            >
              Private
            </button>
          </div>
        </div>
      </section>

      <section className="card stack">
        <h1 className="card__title">WhatsApp Account Linking</h1>
        {user.whatsappAccount ? (
          <div className="row">
            <span className="badge badge--ok">Linked: {user.whatsappAccount.phoneE164}</span>
            <button type="button" className="btn btn--danger" onClick={handleUnlink}>
              Unlink Number
            </button>
          </div>
        ) : (
          <p className="muted">No WhatsApp number is currently linked to your account.</p>
        )}

        {error ? <p className="error-text">{error}</p> : null}
        {message ? <p className="badge badge--ok">{message}</p> : null}

        <form className="form" onSubmit={handleRequestOtp}>
          <div className="field">
            <label htmlFor="phone">WhatsApp Number</label>
            <div className="row" style={{ gap: "8px", alignItems: "stretch" }}>
              <div ref={pickerRef} style={{ position: "relative" }}>
                <button
                  type="button"
                  className="btn btn--secondary"
                  aria-label="Select country code"
                  onClick={() => setCountryDropdownOpen((prev) => !prev)}
                  style={{
                    height: "100%",
                    minWidth: "96px",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "6px",
                    padding: "0 10px",
                    whiteSpace: "nowrap",
                  }}
                >
                  <span>
                    {selectedCountry.iso} {selectedCountry.dialCode}
                  </span>
                  <span style={{ fontSize: "10px", opacity: 0.7 }}>▾</span>
                </button>

                {countryDropdownOpen ? (
                  <div
                    className="card stack"
                    style={{
                      position: "absolute",
                      top: "calc(100% + 6px)",
                      left: 0,
                      width: "290px",
                      maxHeight: "300px",
                      zIndex: 1000,
                      padding: "10px",
                      boxShadow: "0 14px 35px rgba(15, 23, 42, 0.22)",
                    }}
                  >
                    <input
                      type="text"
                      className="input sc-input"
                      placeholder="Search country or code (+91)..."
                      value={countrySearch}
                      onChange={(e) => setCountrySearch(e.target.value)}
                      autoFocus
                    />
                    <div
                      className="stack"
                      style={{
                        maxHeight: "220px",
                        overflowY: "auto",
                        gap: "4px",
                      }}
                    >
                      {filteredCountries.map((c) => (
                        <button
                          key={`${c.iso}-${c.name}`}
                          type="button"
                          className={`btn ${
                            selectedCountry.iso === c.iso ? "sc-btn-primary" : "btn--secondary"
                          }`}
                          style={{
                            justifyContent: "space-between",
                            display: "flex",
                            width: "100%",
                            fontSize: "0.82rem",
                            padding: "6px 10px",
                          }}
                          onClick={() => {
                            setSelectedCountry(c);
                            setCountryDropdownOpen(false);
                            setCountrySearch("");
                          }}
                        >
                          <span style={{ textAlign: "left" }}>{c.name}</span>
                          <span style={{ fontWeight: 700 }}>{c.dialCode}</span>
                        </button>
                      ))}
                      {filteredCountries.length === 0 ? (
                        <span className="muted" style={{ fontSize: "0.8rem", padding: "6px" }}>
                          No matching country found.
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>

              <input
                id="phone"
                type="tel"
                className="input sc-input"
                style={{ flex: 1 }}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="9876543210"
                required
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="channel">Verification Channel</label>
            <select
              id="channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value as OtpChannel)}
            >
              <option value="whatsapp">WhatsApp</option>
              <option value="sms">SMS</option>
            </select>
          </div>

          <div>
            <button type="submit" className="btn">
              {user.whatsappAccount ? "Change Number & Send OTP" : "Send OTP"}
            </button>
          </div>
        </form>

        {challenge ? (
          <form className="form" onSubmit={handleVerifyOtp}>
            <div className="field">
              <label htmlFor="otp">Enter 6-digit OTP for {challenge.phoneE164}</label>
              <input
                id="otp"
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                required
              />
            </div>
            <div>
              <button type="submit" className="btn">
                Verify &amp; Link
              </button>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}
