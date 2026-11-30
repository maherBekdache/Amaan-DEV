import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { getPairing } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useToast } from "../lib/toast";
import type { Pairing } from "../types";

/** Shows the QR code the Amaan phone app scans to use this computer's link checker. */
export default function PhonePanel() {
  const { t } = useI18n();
  const toast = useToast();
  const [p, setP] = useState<Pairing | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    getPairing()
      .then(async (data) => {
        setP(data);
        if (data.enabled && data.pair_uri) setQr(await QRCode.toDataURL(data.pair_uri, { margin: 1, width: 260 }));
      })
      .catch(() => setP({ enabled: false, message: "Amaan's backend is not running." }));
  }, []);

  return (
    <section className="card space-y-5 p-5 sm:p-6">
      <h2 className="title-bar text-lg font-semibold">{t("Connect your phone")}</h2>
      <ol className="stagger ms-5 list-decimal space-y-2 text-sm marker:font-semibold marker:text-primary">
        <li>{t("Install Expo Go from the App Store / Play Store and open the Amaan app (see README: \"Phone app\").")}</li>
        <li>{t("Phone and this computer on the same Wi-Fi.")}</li>
        <li>{t("In the app: Connect to computer → scan this code.")}</li>
      </ol>
      {!p ? null : p.enabled && qr ? (
        <div className="flex flex-wrap items-center gap-5">
          <img src={qr} alt={t("Pairing QR code")} className="h-48 w-48 rounded-md border border-line bg-white p-2 shadow-sm sm:h-56 sm:w-56" />
          <div className="min-w-0 text-sm text-muted">
            <p>{t("Server:")} <span className="break-all font-mono" dir="ltr">{p.server}</span></p>
            <button type="button" className="btn btn-secondary btn-sm mt-3"
              onClick={() => navigator.clipboard?.writeText(p.pair_uri ?? "").then(() => toast(t("Pairing link copied")))}>
              {t("Copy pairing link")}
            </button>
            <p className="mt-1 text-xs text-subtle">{t("For the app in a browser: paste it under “Connect to computer”.")}</p>
            <p className="mt-2 text-xs text-subtle">{t("The code contains a secret. Don't share a photo of it.")}</p>
          </div>
        </div>
      ) : (
        <p className="rounded-md border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning-ink">{t(p.message ?? "")}</p>
      )}
    </section>
  );
}
