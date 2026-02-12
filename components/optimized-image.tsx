/**
 * ✅ PERFORMANCE: Optimized Image Component
 * Implements best practices for LCP and image optimization
 */

import Image from "next/image";
import { IMAGE_CONFIG } from "@/lib/performance";
import type { ImageProps } from "next/image";

interface OptimizedImageProps extends Omit<
  ImageProps,
  "priority" | "quality" | "sizes"
> {
  priority?: boolean;
  quality?: number;
  sizes?: string;
  type?: "lcp" | "content" | "thumbnail";
}

/**
 * ✅ PERFORMANCE: OptimizedImage component
 * Auto-optimizes quality and loading based on usage
 *
 * @param priority - marks image as LCP (eager load, high quality)
 * @param type - type of image: 'lcp' (logo), 'content' (article images), 'thumbnail' (previews)
 *
 * @example
 * // For above-fold LCP images
 * <OptimizedImage src="/logo.png" alt="Logo" priority type="lcp" />
 *
 * // For content images
 * <OptimizedImage src="/article.jpg" alt="Article" type="content" />
 *
 * // For thumbnails
 * <OptimizedImage src="/thumb.jpg" alt="Thumb" type="thumbnail" />
 */
export function OptimizedImage({
  priority,
  type = "content",
  quality,
  sizes,
  ...props
}: OptimizedImageProps) {
  const qualityMap = {
    lcp: IMAGE_CONFIG.QUALITY.LCP,
    content: IMAGE_CONFIG.QUALITY.CONTENT,
    thumbnail: IMAGE_CONFIG.QUALITY.THUMBNAIL,
  };

  return (
    <Image
      {...props}
      priority={priority || false}
      quality={quality || qualityMap[type]}
      sizes={sizes || IMAGE_CONFIG.RESPONSIVE_SIZES}
    />
  );
}

export default OptimizedImage;
