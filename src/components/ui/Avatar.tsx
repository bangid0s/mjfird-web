import { cn } from "@/lib/cn";
import SmartImage from "@/components/media/SmartImage";
import FlowImage from "@/components/media/FlowImage";
import { mediaThumbnail } from "@/lib/media";

// Portrait on a brand-accent field. The background follows the site accent
// colour, so it restyles with the brand.
//
// `fit` picks how the image meets the frame:
// - "contain" (default) pins it to the bottom edge uncropped, so a cut-out PNG
//   stands on the base of the frame instead of being sliced through the middle.
// - "cover" fills the frame, cropping the overflow — for ordinary photographs,
//   where leaving the accent field showing round the edges reads as a gap.
// - "natural" lets the image decide the frame: the frame takes the picture's
//   own proportions, so nothing is cropped and no empty band is left. Size it
//   with `imageClassName` (max heights); `className` styles the frame.
export default function Avatar({
  src,
  alt,
  className,
  fit = "contain",
  sizes = "(min-width: 640px) 40vw, 100vw",
  imageClassName,
}: {
  src: string;
  alt: string;
  className?: string;
  fit?: "contain" | "cover" | "natural";
  sizes?: string;
  /** "natural" only: classes for the image, which sets the frame's size. */
  imageClassName?: string;
}) {
  if (fit === "natural") {
    return (
      <div className={cn("w-fit max-w-full overflow-hidden rounded-[var(--radius-xl)] bg-accent", className)}>
        <FlowImage
          src={mediaThumbnail(src)}
          alt={alt}
          sizes={sizes}
          priority
          className={cn("block h-auto w-auto max-w-full", imageClassName)}
        />
      </div>
    );
  }

  return (
    <div className={cn("relative overflow-hidden rounded-[var(--radius-xl)] bg-accent", className)}>
      <SmartImage
        src={src}
        alt={alt}
        sizes={sizes}
        className={fit === "cover" ? "object-cover object-center" : "object-contain object-bottom"}
      />
    </div>
  );
}
