import type { Metadata } from "next";
import { tr } from "@/i18n/tr";
import { LegalDocument } from "@/components/LegalDocument";

export const metadata: Metadata = { title: tr.legal.privacy.title };

export default function PrivacyPage() {
  return <LegalDocument {...tr.legal.privacy} />;
}
