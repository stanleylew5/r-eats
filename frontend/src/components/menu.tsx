"use client";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { format } from "date-fns";
import lothianData from "@/data/lothian.json";
import glasgowData from "@/data/glasgow.json";
import dietary from "@/data/dietary";
import Image from "next/image";
import logo from "@/public/newlogo.webp";
import Link from "next/link";
import Cookies from "js-cookie";
import { GripVertical } from "lucide-react";
interface MenuItem {
  name: string;
  dietary: string[];
  nutrition: string;
}

type Station = Record<string, MenuItem[]>;
type Meal = Record<string, Station>;
type DiningHall = Record<string, Meal>;
type MenuData = Record<string, DiningHall>;

interface PointerDrag {
  station: string;
  pointerId: number;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  active: boolean;
}

interface Props {
  diningHall: "glasgow" | "lothian";
  meal: "breakfast" | "lunch" | "dinner" | "brunch";
  selectedDate: Date;
  showDietary: boolean;
  stationOrderResetKey: number;
  onStationOrderChange: (hasCustomOrder: boolean) => void;
}

const dataMap: Record<Props["diningHall"], MenuData> = {
  glasgow: glasgowData,
  lothian: lothianData,
};

function capitalizeFirst(str: string) {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function getStationOrderCookie(diningHall: Props["diningHall"]) {
  return `menuStationOrder_${diningHall}`;
}

function readStationOrder(diningHall: Props["diningHall"]) {
  const savedOrder = Cookies.get(getStationOrderCookie(diningHall));
  if (!savedOrder) {
    const previousPreference = Cookies.get(
      `preferredMenuStation_${diningHall}`,
    );
    return previousPreference ? [previousPreference] : [];
  }

  try {
    const parsed: unknown = JSON.parse(savedOrder);
    if (
      Array.isArray(parsed) &&
      parsed.every((station) => typeof station === "string")
    ) {
      return [...new Set(parsed)];
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.warn("Could not read the saved dining station order.", error);
  }

  console.warn("Saved dining station order is not a list of station names.");
  return [];
}

function ClosedMessage({
  diningHall,
  meal,
}: {
  diningHall: string;
  meal: string;
}) {
  return (
    <div className="flex flex-col items-center text-center">
      <p className="text-reats-blue-200 text-3xl font-semibold">Sorry!</p>
      <p className="py-4 font-medium">
        {capitalizeFirst(diningHall)} is closed for {capitalizeFirst(meal)}. Try
        another day!
      </p>
      <Image src={logo} alt="logo" />
    </div>
  );
}

export default function Menu({
  diningHall,
  meal,
  selectedDate,
  showDietary,
  stationOrderResetKey,
  onStationOrderChange,
}: Props) {
  const dateKey = format(selectedDate, "MM/dd/yyyy");
  console.log("dateKey:", dateKey);
  const data = dataMap[diningHall];
  const [stationOrder, setStationOrder] = useState<string[]>([]);
  const [previewOrder, setPreviewOrder] = useState<string[] | null>(null);
  const [draggingStation, setDraggingStation] = useState<string | null>(null);
  const stationElements = useRef(new Map<string, HTMLDivElement>());
  const previousStationTops = useRef<Map<string, number> | null>(null);
  const draggedStation = useRef<string | null>(null);
  const previewOrderRef = useRef<string[] | null>(null);
  const dragHasMoved = useRef(false);
  const pointerDrag = useRef<PointerDrag | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoScrollFrame = useRef<number | null>(null);
  const removePointerListeners = useRef<(() => void) | null>(null);

  useEffect(() => {
    setStationOrder(readStationOrder(diningHall));
  }, [diningHall, stationOrderResetKey]);

  useLayoutEffect(() => {
    const previousTops = previousStationTops.current;
    if (!previousTops) return;
    previousStationTops.current = null;

    const shiftedElements: HTMLDivElement[] = [];
    stationElements.current.forEach((element, station) => {
      const previousTop = previousTops.get(station);
      if (previousTop === undefined) return;

      const offset = previousTop - element.getBoundingClientRect().top;
      if (Math.abs(offset) < 1) return;

      element.style.transition = "none";
      element.style.transform = `translateY(${offset}px)`;
      shiftedElements.push(element);
    });

    if (shiftedElements.length === 0) return;
    const animationFrame = requestAnimationFrame(() => {
      shiftedElements.forEach((element) => {
        element.style.transition = "";
        element.style.transform = "";
      });
    });

    return () => cancelAnimationFrame(animationFrame);
  }, [previewOrder, stationOrder]);

  const diningHallData =
    data[dateKey]?.[diningHall.charAt(0).toUpperCase() + diningHall.slice(1)];
  const mealData =
    diningHallData?.[meal.charAt(0).toUpperCase() + meal.slice(1)];
  if (!mealData || Object.keys(mealData).length === 0) {
    return <ClosedMessage diningHall={diningHall} meal={meal} />;
  }

  const orderToRender = previewOrder ?? stationOrder;
  const stationEntries = Object.entries(mealData).sort(
    ([stationA], [stationB]) => {
      const indexA = orderToRender.indexOf(stationA);
      const indexB = orderToRender.indexOf(stationB);
      if (indexA === -1 && indexB === -1) return 0;
      if (indexA === -1) return 1;
      if (indexB === -1) return -1;
      return indexA - indexB;
    },
  );

  const captureStationPositions = () => {
    const positions = new Map<string, number>();
    stationElements.current.forEach((element, station) => {
      positions.set(station, element.getBoundingClientRect().top);
    });
    previousStationTops.current = positions;
  };

  const saveStationOrder = (visibleOrder: string[]) => {
    captureStationPositions();
    const completeOrder = [
      ...visibleOrder,
      ...stationOrder.filter((station) => !visibleOrder.includes(station)),
    ];
    Cookies.set(
      getStationOrderCookie(diningHall),
      JSON.stringify(completeOrder),
      {
        expires: 365,
      },
    );
    setStationOrder(completeOrder);
    onStationOrderChange(true);
  };

  const moveStationInPreview = (
    draggedStation: string,
    targetStation: string,
    insertAfter: boolean,
  ) => {
    const reordered = [
      ...(previewOrderRef.current ??
        stationEntries.map(([station]) => station)),
    ];
    const draggedIndex = reordered.indexOf(draggedStation);
    const targetIndex = reordered.indexOf(targetStation);
    if (
      draggedStation === targetStation ||
      draggedIndex === -1 ||
      targetIndex === -1
    ) {
      return;
    }

    reordered.splice(draggedIndex, 1);
    const insertionIndex =
      reordered.indexOf(targetStation) + (insertAfter ? 1 : 0);
    reordered.splice(insertionIndex, 0, draggedStation);

    if (
      previewOrderRef.current?.every(
        (station, index) => station === reordered[index],
      )
    ) {
      return;
    }

    captureStationPositions();
    previewOrderRef.current = reordered;
    dragHasMoved.current = true;
    setPreviewOrder(reordered);
  };

  const moveStationByKeyboard = (station: string, offset: number) => {
    const reordered = stationEntries.map(([name]) => name);
    const currentIndex = reordered.indexOf(station);
    const nextIndex = currentIndex + offset;
    if (nextIndex < 0 || nextIndex >= reordered.length) return;

    [reordered[currentIndex], reordered[nextIndex]] = [
      reordered[nextIndex],
      reordered[currentIndex],
    ];
    saveStationOrder(reordered);
  };

  const stopAutoScroll = () => {
    if (autoScrollFrame.current !== null) {
      cancelAnimationFrame(autoScrollFrame.current);
      autoScrollFrame.current = null;
    }
  };

  const clearLongPressTimer = () => {
    if (longPressTimer.current !== null) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const clearPointerListeners = () => {
    removePointerListeners.current?.();
    removePointerListeners.current = null;
  };

  const finishDrag = () => {
    if (dragHasMoved.current && previewOrderRef.current) {
      saveStationOrder(previewOrderRef.current);
    } else if (previewOrderRef.current) {
      captureStationPositions();
    }
    clearLongPressTimer();
    stopAutoScroll();
    clearPointerListeners();
    pointerDrag.current = null;
    draggedStation.current = null;
    previewOrderRef.current = null;
    dragHasMoved.current = false;
    setDraggingStation(null);
    setPreviewOrder(null);
  };

  const cancelDrag = () => {
    if (previewOrderRef.current) captureStationPositions();
    clearLongPressTimer();
    stopAutoScroll();
    clearPointerListeners();
    pointerDrag.current = null;
    draggedStation.current = null;
    previewOrderRef.current = null;
    dragHasMoved.current = false;
    setDraggingStation(null);
    setPreviewOrder(null);
  };

  const startPointerDrag = (drag: PointerDrag) => {
    if (pointerDrag.current !== drag) return;
    clearLongPressTimer();
    drag.active = true;
    draggedStation.current = drag.station;
    previewOrderRef.current = stationEntries.map(([name]) => name);
    dragHasMoved.current = false;
    setPreviewOrder(previewOrderRef.current);
    setDraggingStation(drag.station);
  };

  const updateStationAtPoint = (clientX: number, clientY: number) => {
    const activeStation = draggedStation.current;
    if (!activeStation) return;

    for (const [targetStation, element] of stationElements.current) {
      const bounds = element.getBoundingClientRect();
      if (
        clientX >= bounds.left &&
        clientX <= bounds.right &&
        clientY >= bounds.top &&
        clientY <= bounds.bottom
      ) {
        moveStationInPreview(
          activeStation,
          targetStation,
          clientY >= bounds.top + bounds.height / 2,
        );
        return;
      }
    }
  };

  const autoScrollStep = () => {
    autoScrollFrame.current = null;
    const drag = pointerDrag.current;
    if (!drag?.active) return;

    const edgeSize = Math.min(88, window.innerHeight * 0.15);
    let scrollDelta = 0;
    if (drag.clientY < edgeSize) {
      scrollDelta = -Math.ceil(((edgeSize - drag.clientY) / edgeSize) * 16);
    } else if (drag.clientY > window.innerHeight - edgeSize) {
      scrollDelta = Math.ceil(
        ((drag.clientY - (window.innerHeight - edgeSize)) / edgeSize) * 16,
      );
    }
    if (scrollDelta === 0) return;

    const previousScrollY = window.scrollY;
    window.scrollBy(0, scrollDelta);
    if (window.scrollY === previousScrollY) return;

    updateStationAtPoint(drag.clientX, drag.clientY);
    autoScrollFrame.current = requestAnimationFrame(autoScrollStep);
  };

  const updateAutoScroll = (clientY: number) => {
    const edgeSize = Math.min(88, window.innerHeight * 0.15);
    const nearEdge =
      clientY < edgeSize || clientY > window.innerHeight - edgeSize;
    if (nearEdge && autoScrollFrame.current === null) {
      autoScrollFrame.current = requestAnimationFrame(autoScrollStep);
    } else if (!nearEdge) {
      stopAutoScroll();
    }
  };

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    station: string,
  ) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();

    const drag: PointerDrag = {
      station,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      clientX: event.clientX,
      clientY: event.clientY,
      active: false,
    };
    pointerDrag.current = drag;

    const onMove = (pointerEvent: PointerEvent) =>
      handlePointerMove(pointerEvent);
    const onUp = (pointerEvent: PointerEvent) => handlePointerUp(pointerEvent);
    const onCancel = (pointerEvent: PointerEvent) =>
      handlePointerCancel(pointerEvent);
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    removePointerListeners.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };

    if (event.pointerType === "touch") {
      longPressTimer.current = setTimeout(() => startPointerDrag(drag), 250);
    } else {
      startPointerDrag(drag);
    }
  };

  const handlePointerMove = (event: PointerEvent) => {
    const drag = pointerDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.clientX = event.clientX;
    drag.clientY = event.clientY;

    if (!drag.active) {
      const distance = Math.hypot(
        drag.clientX - drag.startX,
        drag.clientY - drag.startY,
      );
      if (distance > 10) {
        clearLongPressTimer();
        clearPointerListeners();
        pointerDrag.current = null;
      }
      return;
    }

    event.preventDefault();
    updateStationAtPoint(drag.clientX, drag.clientY);
    updateAutoScroll(drag.clientY);
  };

  const handlePointerUp = (event: PointerEvent) => {
    if (pointerDrag.current?.pointerId !== event.pointerId) return;
    if (!pointerDrag.current.active) {
      clearLongPressTimer();
      clearPointerListeners();
      pointerDrag.current = null;
      return;
    }
    finishDrag();
  };

  const handlePointerCancel = (event: PointerEvent) => {
    if (pointerDrag.current?.pointerId === event.pointerId) cancelDrag();
  };

  return (
    <div>
      {stationEntries.map(([station, items]) => {
        const cleanStation = station.replace(/^--\s*|\s*--$/g, "").trim();

        return (
          <div
            key={station}
            ref={(element) => {
              if (element) stationElements.current.set(station, element);
              else stationElements.current.delete(station);
            }}
            className={`border-reats-blue-100 mx-4 mb-4 rounded-xl border-1 transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none md:mx-12 ${
              draggingStation === station ? "scale-[0.99] opacity-40" : ""
            }`}
          >
            <div className="bg-reats-blue-50 mb-2 flex items-center gap-2 rounded-t-xl py-2 pr-2 pl-2">
              <button
                type="button"
                onPointerDown={(event) => handlePointerDown(event, station)}
                onContextMenu={(event) => event.preventDefault()}
                onKeyDown={(event) => {
                  if (event.key === "ArrowUp") {
                    event.preventDefault();
                    moveStationByKeyboard(station, -1);
                  } else if (event.key === "ArrowDown") {
                    event.preventDefault();
                    moveStationByKeyboard(station, 1);
                  }
                }}
                aria-label={`Reorder ${cleanStation}. Use the up and down arrow keys to move it.`}
                title="Hold or drag to reorder; use the arrow keys to move"
                className="text-reats-blue-200 cursor-grab touch-none rounded p-1 select-none hover:bg-white active:cursor-grabbing"
              >
                <GripVertical className="h-5 w-5" aria-hidden="true" />
              </button>
              <p className="text-lg font-semibold">{cleanStation}</p>
            </div>
            <div
              className={`grid ${showDietary ? "grid-cols-1" : "grid-cols-2"} justify-center gap-x-2 px-4 md:grid-cols-4`}
            >
              {items.map((item, idx) => (
                <Link
                  href={item.nutrition ? item.nutrition : "/"}
                  key={idx}
                  target="_blank"
                  className={`border-reats-blue-100 hover:border-reats-blue-200 mb-2 rounded-lg ${showDietary ? "text-left" : "flex items-center justify-center md:justify-start"} border-1 p-2 hover:shadow-md`}
                >
                  <div
                    className={`font-medium ${showDietary ? "text-left" : "text-center"}`}
                  >
                    {item.name}
                  </div>
                  {showDietary && (
                    <div className="mt-1 flex flex-wrap gap-2">
                      {item.dietary.map((restriction, i) => {
                        const config = dietary[restriction];
                        if (!config) return null;
                        const Icon = config.icon;
                        return (
                          <div
                            key={i}
                            className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${config.color}`}
                          >
                            <Icon className="h-3 w-3" />
                            <span>{config.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Link>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
