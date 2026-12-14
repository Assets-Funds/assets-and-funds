"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useReducedMotion } from "@/components/finance/performance-chart";
import { Button } from "@/components/ui/button";

const SLIDE_MS = 6000;

/** One highlighted feature: its icon, a short title and one line of explanation. */
export type Feature = { icon: React.ReactNode; title: string; body: string };

/**
 * Carousel of the app's main features. It advances on its own, stops while the pointer or focus
 * is on it, can be paused, and never moves when the visitor asked for less motion.
 *
 * @param items - The slides, in order.
 * @param labels - Translated names for the region and the pause button.
 */
export function FeatureCarousel({
  items,
  labels,
}: {
  items: readonly Feature[];
  labels: { group: string; pause: string; play: string };
}): React.JSX.Element {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hold, setHold] = useState(false);
  const reduced = useReducedMotion();
  const auto = !paused && !hold && !reduced;

  useEffect(() => {
    if (!auto) return;
    const id = setTimeout(
      () => setIndex((i) => (i + 1) % items.length),
      SLIDE_MS,
    );
    return () => clearTimeout(id);
  }, [auto, index, items.length]);

  return (
    <section
      aria-roledescription="carousel"
      aria-label={labels.group}
      className="flex flex-col gap-4"
      onPointerEnter={() => setHold(true)}
      onPointerLeave={() => setHold(false)}
      onFocus={() => setHold(true)}
      onBlur={() => setHold(false)}
    >
      <div className="overflow-hidden">
        <div
          aria-live={auto ? "off" : "polite"}
          className="flex transition-transform duration-500 ease-out motion-reduce:transition-none"
          style={{ transform: `translateX(-${index * 100}%)` }}
        >
          {items.map((item, i) => (
            <div
              key={item.title}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} / ${items.length}`}
              inert={i !== index}
              className="flex w-full shrink-0 flex-col gap-2 pr-4"
            >
              <span aria-hidden className="text-primary [&_svg]:size-5">
                {item.icon}
              </span>
              <h3 className="font-serif text-xl">{item.title}</h3>
              <p className="text-muted-foreground text-sm text-pretty">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between">
        <div className="flex items-center">
          {items.map((item, i) => (
            <button
              key={item.title}
              type="button"
              aria-label={item.title}
              aria-current={i === index}
              onClick={() => setIndex(i)}
              className="focus-visible:outline-ring flex h-8 items-center px-1 outline-offset-0 focus-visible:outline-2"
            >
              <span
                aria-hidden
                className={`block h-0.5 w-8 transition-colors ${i === index ? "bg-primary" : "bg-border"}`}
              />
            </button>
          ))}
        </div>
        {!reduced && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={paused ? labels.play : labels.pause}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play /> : <Pause />}
          </Button>
        )}
      </div>
    </section>
  );
}
