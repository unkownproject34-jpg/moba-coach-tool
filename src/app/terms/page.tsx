import type { Metadata } from "next";
import { tr } from "@/i18n/tr";
import { LegalDocument } from "@/components/LegalDocument";

export const metadata: Metadata = { title: tr.legal.terms.title };

export default function TermsPage() {
  return <LegalDocument {...tr.legal.terms} />;
}
