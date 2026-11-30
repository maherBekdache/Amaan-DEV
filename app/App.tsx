// Amaan phone app: paste a message or link, scan a QR code, pick a screenshot, or check WhatsApp.
// Messages, codes and images are analyzed on the phone. Only links are sent to the
// paired computer, which checks them in URL.vet's sandbox and against safety lists.
import { CameraView, scanFromURLAsync, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { runCheck, type Checked } from "./src/check";
import { LangProvider, useI18n } from "./src/i18n";
import "./src/qrDecoder";
import { forgetPairing, health, hostOf, isLocalNetwork, loadPairing, parsePairing, savePairing, type Pairing } from "./src/server";
import { Button, C, Card, FadeIn, ResultCard, s } from "./src/ui";
import WhatsAppTab from "./src/WhatsAppTab";

type Scan = null | "check" | "pair";
type Tab = "check" | "whatsapp";

export default function App() {
  return (
    <SafeAreaProvider>
      <LangProvider>
        <StatusBar style="dark" />
        <Main />
      </LangProvider>
    </SafeAreaProvider>
  );
}

function Main() {
  const { t, msg, rtl } = useI18n();
  const { width } = useWindowDimensions();
  const wide = width >= 600; // tablets, landscape phones, desktop
  const [text, setText] = useState("");
  const [result, setResult] = useState<Checked | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState<Scan>(null);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [showConnect, setShowConnect] = useState(false);
  const [pairCode, setPairCode] = useState(""); // kept here: the scanner replaces the screen
  const [tab, setTab] = useState<Tab>("check");
  const scroll = useRef<{ scrollTo: (o: { y: number; animated?: boolean }) => void } | null>(null);

  useEffect(() => {
    loadPairing().then(setPairing);
  }, []);

  async function check(input: { text?: string; qr?: string[] }) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await runCheck(input, pairing));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function onCodes(codes: string[]) {
    setScan(null);
    // Everything in a QR code is untrusted: it is only analyzed, never opened.
    if (codes.some((c) => parsePairing(c))) {
      setError(t("That's an Amaan pairing code. To connect this phone, use “Connect to computer” at the top."));
      return;
    }
    check({ qr: codes });
  }

  async function pickScreenshot() {
    setError(null);
    const pick = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    if (pick.canceled || !pick.assets?.[0]) return;
    try {
      const codes = (await scanFromURLAsync(pick.assets[0].uri, ["qr"])).map((c) => c.data).filter(Boolean);
      if (!codes.length) setError(t("No QR code found in this picture. Try a sharper screenshot."));
      else onCodes(codes);
    } catch {
      setError(t("Couldn't read this picture. Try another screenshot."));
    }
  }

  async function paste() {
    const v = await Clipboard.getStringAsync();
    if (v) setText(v);
  }

  if (scan) {
    return <Scanner mode={scan} onCodes={scan === "pair" ? (c) => { setScan(null); setShowConnect(true); setPairCode(c[0]); } : onCodes}
      onCancel={() => setScan(null)} />;
  }

  const page = { maxWidth: 720, width: "100%" as const, alignSelf: "center" as const };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, direction: rtl ? "rtl" : "ltr" }} edges={["top", "left", "right"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView ref={scroll as never} stickyHeaderIndices={[0]} keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 32 }}>
          {/* Header + tabs: locked to the top while scrolling. */}
          <View style={{ backgroundColor: "rgba(241,245,249,0.96)", borderBottomWidth: 1, borderBottomColor: C.line }}>
            <View style={[page, { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, gap: 10 }]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={{ width: 36, height: 36, borderRadius: 11, backgroundColor: C.brand, alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontSize: 18 }}>🛡️</Text>
                </View>
                <Text style={{ fontSize: 22, fontWeight: "800", color: C.ink, flexShrink: 1 }}>{t("Amaan")}</Text>
                <View style={{ flex: 1 }} />
                <LangToggle />
                <Pressable onPress={() => setShowConnect((v) => !v)} accessibilityRole="button" hitSlop={6}
                  accessibilityLabel={pairing ? t("Connected to {host}", { host: hostOf(pairing.server) }) : t("Connect to computer")}
                  style={({ pressed }) => [{
                    flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999,
                    backgroundColor: pairing ? "#d1fae5" : C.card, borderWidth: 1, borderColor: pairing ? "#6ee7b7" : C.line,
                  }, pressed && { opacity: 0.7 }]}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: pairing ? "#059669" : "#94a3b8" }} />
                  <Text style={{ color: pairing ? "#065f46" : C.muted, fontWeight: "600", fontSize: 13 }} numberOfLines={1}>
                    {pairing ? (wide ? hostOf(pairing.server) : t("Connected")) : t("Connect")}
                  </Text>
                </Pressable>
              </View>
              <View style={{ flexDirection: "row", gap: 6, backgroundColor: "#e2e8f0", padding: 4, borderRadius: 14 }} accessibilityRole="tablist">
                {([["check", "🔍", "Check"], ["whatsapp", "💬", "WhatsApp"]] as const).map(([id, icon, label]) => (
                  <Pressable key={id} onPress={() => { setTab(id); scroll.current?.scrollTo({ y: 0, animated: true }); }}
                    accessibilityRole="tab" accessibilityState={{ selected: tab === id }}
                    style={({ pressed }) => [{
                      flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: "center",
                      backgroundColor: tab === id ? C.card : "transparent",
                      shadowColor: "#0f172a", shadowOpacity: tab === id ? 0.1 : 0, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
                      elevation: tab === id ? 2 : 0,
                    }, pressed && { opacity: 0.75 }]}>
                    <Text style={{ fontWeight: "700", color: tab === id ? C.brandDark : C.muted }}>{icon} {t(label)}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>

          <View style={[page, { padding: 16, gap: 14 }]}>
            {showConnect && (
              <FadeIn>
                <Connect pairing={pairing} code={pairCode} setCode={setPairCode}
                  onChange={(p) => { setPairing(p); if (p) setShowConnect(false); }} onScan={() => setScan("pair")} />
              </FadeIn>
            )}

            {tab === "whatsapp" ? <WhatsAppTab pairing={pairing} /> : <>
              <FadeIn>
                <View style={{ gap: 4, paddingVertical: 4 }}>
                  <Text style={{ fontSize: wide ? 30 : 26, fontWeight: "800", color: C.brandDark }}>{t("Is this a scam?")}</Text>
                  <Text style={s.muted}>{t("Paste a message or link, scan a QR code, or pick a screenshot. Amaan tells you if it's dangerous, and why.")}</Text>
                </View>
              </FadeIn>
              <FadeIn delay={80}>
                <Card>
                  <TextInput value={text} onChangeText={setText} multiline placeholder={t("Paste a message or a link…")}
                    placeholderTextColor="#94a3b8" autoCorrect={false} autoCapitalize="none" maxLength={20000}
                    accessibilityLabel={t("Message or link to check")}
                    style={{
                      minHeight: 120, borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 12, fontSize: 16,
                      color: C.ink, textAlignVertical: "top", backgroundColor: "#f8fafc", textAlign: rtl ? "right" : "left",
                    }} />
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <Button title={t("Paste")} icon="📋" kind="plain" onPress={paste} />
                    <Button title={busy ? t("Checking…") : t("Check")} icon="🔍" disabled={busy || !text.trim()} onPress={() => check({ text })} />
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
                    <Text style={[s.muted, { fontSize: 12 }]}>{t("or")}</Text>
                    <View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
                  </View>
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <Tile icon="📷" label={t("Scan QR")} disabled={busy} onPress={() => setScan("check")} />
                    <Tile icon="🖼️" label={t("Screenshot")} disabled={busy} onPress={pickScreenshot} />
                  </View>
                </Card>
              </FadeIn>

              {busy && (
                <View style={{ flexDirection: "row", gap: 10, alignItems: "center", padding: 12, backgroundColor: C.card, borderRadius: 14 }}>
                  <ActivityIndicator color={C.brand} />
                  <Text style={[s.muted, { flex: 1 }]}>
                    {pairing ? t("Checking… links are opened only in the computer's sandbox (up to a minute).") : t("Checking…")}
                  </Text>
                </View>
              )}
              {error && <Text style={s.note}>⚠️ {msg(error)}</Text>}
              {result && <ResultCard r={result} pairing={pairing} />}
            </>}

            <Text style={[s.muted, { fontSize: 12, textAlign: "center", marginTop: 8 }]}>
              {t("Messages and pictures stay on this phone. Only links are sent to your computer for checking. Nothing is saved.")}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Big icon-over-label action. */
function Tile({ icon, label, onPress, disabled }: { icon: string; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      style={(state) => {
        const hovered = (state as { hovered?: boolean }).hovered;
        return [{
          flex: 1, minHeight: 84, alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 16,
          borderWidth: 1, borderColor: hovered ? "#2dd4bf" : C.line, backgroundColor: hovered ? C.brandTint : C.card,
        }, state.pressed && { transform: [{ scale: 0.96 }], backgroundColor: C.brandTint }, disabled && { opacity: 0.45 }];
      }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: C.brandTint, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 20 }}>{icon}</Text>
      </View>
      <Text style={{ fontWeight: "600", color: C.ink }}>{label}</Text>
    </Pressable>
  );
}

function LangToggle() {
  const { lang, setLang } = useI18n();
  return (
    <View style={{ flexDirection: "row", borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, overflow: "hidden" }}
      accessibilityRole="radiogroup" accessibilityLabel="Language / اللغة">
      {(["en", "ar"] as const).map((l) => (
        <Pressable key={l} onPress={() => setLang(l)} accessibilityRole="radio" accessibilityState={{ checked: lang === l }}
          style={{ paddingHorizontal: 10, paddingVertical: 6, backgroundColor: lang === l ? C.brand : "transparent" }}>
          <Text style={{ fontSize: 12, fontWeight: "700", color: lang === l ? "#fff" : C.muted }}>{l === "en" ? "EN" : "ع"}</Text>
        </Pressable>
      ))}
    </View>
  );
}

interface ConnectProps {
  pairing: Pairing | null;
  code: string;
  setCode: (c: string) => void;
  onChange: (p: Pairing | null) => void;
  onScan: () => void;
}

function Connect({ pairing, code, setCode, onChange, onScan }: ConnectProps) {
  const { t, msg, rtl } = useI18n();
  const [note, setNote] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const candidate = parsePairing(code);

  async function connect(p: Pairing) {
    setTesting(true);
    setNote(null);
    try {
      const h = await health(p);
      await savePairing(p);
      setCode("");
      onChange(p);
      if (!h.link_sandbox) setNote(t("Connected, but the computer's link sandbox (URL.vet) is off. Links will be checked by lists only."));
    } catch (e) {
      setNote(e instanceof Error ? msg(e.message) : String(e));
    } finally {
      setTesting(false);
    }
  }

  if (pairing) {
    return (
      <Card>
        <Text style={s.h2}>{t("Connected to {host}", { host: hostOf(pairing.server) })}</Text>
        <Text style={s.muted}>{t("Links you check are sent to this computer, opened in its sandbox, and checked against safety lists.")}</Text>
        {note && <Text style={s.note}>{note}</Text>}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Button title={testing ? t("Testing…") : t("Test connection")} kind="plain" disabled={testing} onPress={() => connect(pairing)} />
          <Button title={t("Disconnect")} kind="plain" onPress={async () => { await forgetPairing(); onChange(null); }} />
        </View>
      </Card>
    );
  }

  return (
    <Card>
      <Text style={s.h2}>{t("Connect to your computer")}</Text>
      <Text style={s.muted}>{t("On the computer, run start-everything.bat, open Amaan and go to the “Phone app” tab. Scan the code shown there.")}</Text>
      <Button title={t("Scan pairing code")} icon="📷" onPress={onScan} />
      <TextInput value={code} onChangeText={setCode} placeholder={t("…or paste the pairing link (amaan://pair?…)")} autoCapitalize="none"
        autoCorrect={false} placeholderTextColor="#94a3b8"
        style={{ borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 10, fontSize: 14, color: C.ink, textAlign: rtl ? "right" : "left" }} />
      {!!code && !candidate && <Text style={s.note}>{t("That isn't an Amaan pairing code.")}</Text>}
      {candidate && (
        <View style={{ gap: 8 }}>
          <Text style={{ color: C.ink }}>{t("Connect to {host}?", { host: hostOf(candidate.server) })}</Text>
          {!isLocalNetwork(candidate.server) && (
            <Text style={s.note}>⚠️ {t("This is not on your home network. Only connect if it is your team's Amaan server: the links you check will be sent there.")}</Text>
          )}
          <Button title={testing ? t("Connecting…") : t("Connect")} disabled={testing} onPress={() => connect(candidate)} />
        </View>
      )}
      {note && <Text style={s.note}>{note}</Text>}
    </Card>
  );
}

function Scanner({ mode, onCodes, onCancel }: { mode: "check" | "pair"; onCodes: (codes: string[]) => void; onCancel: () => void }) {
  const { t, msg, rtl } = useI18n();
  const [perm, requestPerm] = useCameraPermissions();
  const done = useRef(false);

  function onScanned(r: BarcodeScanningResult) {
    if (done.current || !r.data) return;
    if (mode === "pair" && !parsePairing(r.data)) return; // keep looking for the pairing code
    done.current = true;
    onCodes([r.data]);
  }

  if (!perm) return <View style={{ flex: 1, backgroundColor: "#000" }} />;
  if (!perm.granted) {
    return (
      <SafeAreaView style={{ flex: 1, padding: 24, gap: 14, justifyContent: "center", backgroundColor: C.bg, direction: rtl ? "rtl" : "ltr" }}>
        <Text style={s.h2}>{t("Camera needed")}</Text>
        <Text style={s.muted}>{t("Amaan uses the camera only to read QR codes. Nothing is recorded or uploaded.")}</Text>
        <Button title={t("Allow camera")} onPress={requestPerm} style={{ flexGrow: 0 }} />
        <Button title={t("Cancel")} kind="plain" onPress={onCancel} style={{ flexGrow: 0 }} />
      </SafeAreaView>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={onScanned} />
      {/* Viewfinder */}
      <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: 240, height: 240, borderRadius: 24, borderWidth: 3, borderColor: "#5eead4" }} />
      </View>
      <SafeAreaView style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: 16, gap: 10 }}>
        <Text style={{ color: "#fff", textAlign: "center", fontSize: 15, fontWeight: "600" }}>
          {t(mode === "pair" ? "Point at the code in Amaan's “Phone app” tab" : "Point at the QR code. It won't be opened.")}
        </Text>
        <Button title={t("Cancel")} kind="plain" onPress={onCancel} style={{ flexGrow: 0 }} />
      </SafeAreaView>
    </View>
  );
}
