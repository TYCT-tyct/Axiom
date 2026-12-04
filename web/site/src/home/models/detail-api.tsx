import { CopyButton, SegmentedControl } from "@axiom/ui";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShellContext } from "../models-frame";
import type { Entry } from "./catalog";
import s from "./detail-api.module.css";
import { Badge, Fine, Lede, Pending, Rows } from "./parts";

// 调用: the site's Base URL, the interfaces the model answers on (its vendor's own one marked 推荐), and a sample in
// curl, Python or Node with the model's ID and the site's address filled in.

type Language = "curl" | "python" | "node";
// the tools' own names, the same in every language
const sampleLanguages = [
  { value: "curl", label: "curl" },
  { value: "python", label: "Python" },
  { value: "node", label: "Node.js" },
] as const satisfies readonly { value: Language; label: string }[];

// Only the routes the gateway serves (internal/gateway/handler.go): it has no endpoint for images, speech or video yet,
// so a model of those types lists none and the page says 待定.
export function endpointsOf(entry: Entry): { key: string; path: string; native: boolean }[] {
  if (entry.type === "embedding") return [{ key: "embeddings", path: "/v1/embeddings", native: true }];
  if (entry.type === "rerank") return [{ key: "rerank", path: "/v1/rerank", native: true }];
  if (entry.type !== "text") return [];
  return [
    { key: "chat", path: "/v1/chat/completions", native: entry.author !== "anthropic" && entry.author !== "google" },
    { key: "messages", path: "/v1/messages", native: entry.author === "anthropic" },
    { key: "gemini", path: `/v1beta/models/${entry.id}:generateContent`, native: entry.author === "google" },
  ];
}

export function sample(entry: Entry, language: Language, v1: string, words: { hello: string; key: string }) {
  if (entry.type === "embedding") {
    return `curl ${v1}/embeddings \\\n  -H "Authorization: Bearer $AXIOM_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "${entry.id}", "input": "${words.hello}"}'`;
  }
  if (entry.type === "rerank") {
    return `curl ${v1}/rerank \\\n  -H "Authorization: Bearer $AXIOM_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "${entry.id}", "query": "${words.hello}", "documents": ["${words.hello}"]}'`;
  }
  if (language === "python") {
    return `from openai import OpenAI\n\nclient = OpenAI(\n    base_url="${v1}",\n    api_key="${words.key}",\n)\nr = client.chat.completions.create(\n    model="${entry.id}",\n    messages=[{"role": "user", "content": "${words.hello}"}],\n)\nprint(r.choices[0].message.content)`;
  }
  if (language === "node") {
    return `import OpenAI from "openai";\n\nconst client = new OpenAI({\n  baseURL: "${v1}",\n  apiKey: process.env.AXIOM_KEY,\n});\nconst r = await client.chat.completions.create({\n  model: "${entry.id}",\n  messages: [{ role: "user", content: "${words.hello}" }],\n});\nconsole.log(r.choices[0].message.content);`;
  }
  return `curl ${v1}/chat/completions \\\n  -H "Authorization: Bearer $AXIOM_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "${entry.id}",\n    "messages": [{"role": "user", "content": "${words.hello}"}]\n  }'`;
}

// The sample's box: the language switch (text models only; the others have one sample) and the copy button.
function Sample({
  text,
  language,
  onLanguage,
  code,
}: {
  text: boolean;
  language: Language;
  onLanguage: (language: Language) => void;
  code: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={s.code}>
      <div className={s.codeHead}>
        {text ? (
          <SegmentedControl<Language>
            label={t("modelList.detail.api.language")}
            value={language}
            options={sampleLanguages}
            onChange={onLanguage}
          />
        ) : (
          <span className={s.only}>{sampleLanguages[0].label}</span>
        )}
        <CopyButton text={code} label={t("modelList.detail.api.copy")} />
      </div>
      <pre>{code}</pre>
    </div>
  );
}

export function ApiSection({ entry }: { entry: Entry }) {
  const { t } = useTranslation();
  const { brand } = useContext(ShellContext);
  const [language, setLanguage] = useState<Language>("curl");
  const root = brand?.api_base_url?.replace(/\/+$/, "");
  const v1 = root ? `${root}/v1` : t("modelList.detail.api.noBase");
  const text = entry.type === "text";
  const endpoints = endpointsOf(entry);
  const code = sample(entry, text ? language : "curl", v1, {
    hello: t("modelList.detail.api.hello"),
    key: t("modelList.detail.api.yourKey"),
  });
  return (
    <>
      <Lede>{t("modelList.detail.api.lede")}</Lede>
      <div className={s.base}>
        <span>{t("modelList.detail.api.base")}</span>
        <code>{v1}</code>
        {root ? <CopyButton text={v1} label={t("modelList.detail.api.copyBase")} compact /> : null}
      </div>
      {endpoints.length === 0 ? (
        <Fine>
          <Pending /> {t("modelList.detail.api.none")}
        </Fine>
      ) : (
        <>
          <Rows
            cols="minmax(0,1fr) minmax(0,1.4fr)"
            head={[t("modelList.detail.api.endpoint"), t("modelList.detail.api.path")]}
            rows={endpoints.map((one) => ({
              key: one.key,
              cells: [
                <span key="name">
                  {t(`modelList.detail.api.${one.key}` as "modelList.detail.api.chat")}
                  {one.native && text ? <Badge>{t("modelList.detail.api.recommended")}</Badge> : null}
                </span>,
                <code key="path" className={s.path}>
                  {one.path}
                </code>,
              ],
            }))}
          />
          <Sample text={text} language={language} onLanguage={setLanguage} code={code} />
        </>
      )}
    </>
  );
}
