// One icon set for the whole site (Lucide). Components ask for an icon by a short name, so the set can
// change in one place. Decorative by default (hidden from screen readers); pass `label` when an icon is
// the only content of a control.
import {
  AlertTriangle, Bot, Camera, Check, CheckCircle2, ChevronDown, ClipboardPaste, Copy, ExternalLink, FileText, Globe,
  History, Image, Info, Languages, Link2, Loader2, Lock, Mail, MapPin, Menu, MessageCircle, Mic, Moon, OctagonAlert,
  Phone, PhoneCall, QrCode, Radio, Search, ShieldCheck, Smartphone, Sparkles, Sun, Trash2, Upload, Video, Wifi, X,
  type LucideIcon,
} from "lucide-react";

const ICONS = {
  search: Search, languages: Languages, message: MessageCircle, phone: Smartphone, image: Image, camera: Camera,
  qr: QrCode, mic: Mic, live: Radio, shield: ShieldCheck, lock: Lock, globe: Globe, sparkles: Sparkles, ai: Bot,
  danger: OctagonAlert, warning: AlertTriangle, ok: CheckCircle2, info: Info, check: Check, copy: Copy,
  paste: ClipboardPaste, sun: Sun, moon: Moon, menu: Menu, close: X, chevron: ChevronDown, external: ExternalLink,
  file: FileText, upload: Upload, history: History, trash: Trash2, loader: Loader2, call: PhoneCall, tel: Phone,
  video: Video, mail: Mail, map: MapPin, wifi: Wifi, link: Link2,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export default function Icon({ name, className = "h-5 w-5", label }: { name: IconName; className?: string; label?: string }) {
  const C = ICONS[name];
  return <C className={`shrink-0 ${className}`} strokeWidth={1.9} aria-hidden={label ? undefined : true} aria-label={label} role={label ? "img" : undefined} />;
}
