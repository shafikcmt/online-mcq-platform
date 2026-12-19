import { FileText } from "lucide-react";
import Link from "next/link";

import type { Lang } from "@/lib/i18n";
import { translator } from "@/lib/i18n";
import type { Material } from "@/lib/materials";

import { Chip } from "./cards";
import { VideoPlayer } from "./video-player";

const sizeText = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** A long description is cut to four lines with "Show more"; a hidden checkbox does the toggling, so it
 * works without JavaScript and by keyboard (the label shows a focus ring). A short one is shown whole. */
function Description({
  id,
  text,
  more,
  less,
}: {
  id: string;
  text: string;
  more: string;
  less: string;
}) {
  const long = text.length > 220 || text.split("\n").length > 4;
  if (!long)
    return (
      <p className="text-sm leading-relaxed whitespace-pre-line text-ink-muted">
        {text}
      </p>
    );
  const toggle =
    "mt-1 cursor-pointer text-sm font-bold text-brand-700 hover:underline peer-focus-visible:rounded peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-600";
  return (
    <div>
      <input id={id} type="checkbox" className="peer sr-only" />
      <p className="line-clamp-4 text-sm leading-relaxed whitespace-pre-line text-ink-muted peer-checked:line-clamp-none">
        {text}
      </p>
      <label
        htmlFor={id}
        className={`${toggle} inline-block peer-checked:hidden`}
      >
        {more}
      </label>
      <label
        htmlFor={id}
        className={`${toggle} hidden peer-checked:inline-block`}
      >
        {less}
      </label>
    </div>
  );
}

/** One study material: a video (play on demand) or a PDF handout (opens through the API address). */
export function MaterialCard({
  material,
  lang,
}: {
  material: Material;
  lang: Lang;
}) {
  const t = translator(lang);
  const place = [material.category?.name, material.subject?.name]
    .filter(Boolean)
    .join(" · ");
  return (
    <article className="lift flex h-full flex-col gap-3 rounded-[1rem] border border-line bg-surface p-4 shadow-sm sm:p-5">
      {material.kind === "video" ? (
        <VideoPlayer
          id={material.youtube_id}
          title={material.title}
          playLabel={t("materials.play", { title: material.title })}
          watchLabel={t("materials.watchOnYoutube")}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={material.kind === "video" ? "accent" : "neutral"}>
          {material.kind === "video"
            ? t("materials.videoLabel")
            : t("materials.pdfLabel")}
        </Chip>
        {place ? (
          <span className="text-xs text-ink-subtle">{place}</span>
        ) : null}
      </div>
      <h2
        className="line-clamp-3 text-lg leading-snug font-semibold text-balance text-ink"
        title={material.title}
      >
        {material.title}
      </h2>
      {material.description ? (
        <Description
          id={`material-${material.id}`}
          text={material.description}
          more={t("materials.showMore")}
          less={t("materials.showLess")}
        />
      ) : null}
      {/* Teacher, related exam and the PDF button sit at the bottom, so every card in a row ends alike. */}
      <div className="mt-auto flex flex-col gap-3 pt-1">
        {material.teacher || material.exam ? (
          <div className="flex flex-col gap-1.5 border-t border-line pt-3 text-sm">
            {material.teacher ? (
              <p className="text-ink-muted">
                {t("materials.teacher", { name: material.teacher })}
              </p>
            ) : null}
            {material.exam ? (
              <Link
                href={`/${lang}/exams/${material.exam.slug}`}
                className="font-semibold text-brand-700 hover:underline"
              >
                {t("materials.exam", { name: material.exam.name })}
              </Link>
            ) : null}
          </div>
        ) : null}
        {material.kind === "pdf" && material.pdf.available ? (
          <a
            href={`/api/v1/public/materials/${material.id}/pdf/`}
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-line-strong px-4 text-sm font-semibold text-brand-700 transition-colors hover:border-brand-600 hover:bg-brand-50 active:scale-[0.99]"
          >
            <FileText className="size-4" aria-hidden />
            {t("materials.openPdf")}
            <span className="font-normal text-ink-subtle">
              ({sizeText(material.pdf.size_bytes)})
            </span>
          </a>
        ) : null}
      </div>
    </article>
  );
}
