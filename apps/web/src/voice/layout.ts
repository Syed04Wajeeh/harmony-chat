export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Layout {
  boxes: Box[];
  /** More than the space there is means scrolling. */
  height: number;
}

interface Space {
  width: number;
  height: number;
}

export const GAP = 12;
const RATIO = 16 / 9;
/** Narrower than this a name and a face do not fit any more. */
const MIN_WIDTH = 150;
const STRIP_HEIGHT = 112;
/** A phone on its side has width to spare and no height. */
const LOW = 360;
const SIDE_WIDTH = 132;

/** As large as possible for this many equal tiles, with a last row in the middle. */
export function grid(count: number, space: Space, maxWidth = Infinity): Layout {
  let columns = 1;
  let width = 0;
  for (let tried = 1; tried <= count; tried++) {
    const rows = Math.ceil(count / tried);
    const fits = Math.min(
      (space.width - GAP * (tried - 1)) / tried,
      ((space.height - GAP * (rows - 1)) / rows) * RATIO,
      maxWidth,
    );
    if (fits >= width) {
      columns = tried;
      width = fits;
    }
  }
  if (width < MIN_WIDTH) {
    columns = Math.min(count, Math.max(1, Math.floor((space.width + GAP) / (MIN_WIDTH + GAP))));
    width = (space.width - GAP * (columns - 1)) / columns;
  }
  const height = width / RATIO;
  const rows = Math.ceil(count / columns);
  const used = rows * height + GAP * (rows - 1);
  const start = Math.max(0, (space.height - used) / 2);
  const boxes = Array.from({ length: count }, (_, index): Box => {
    const row = Math.floor(index / columns);
    const inRow = row === rows - 1 ? count - row * columns : columns;
    const side = (space.width - inRow * width - GAP * (inRow - 1)) / 2;
    return {
      left: side + (index % columns) * (width + GAP),
      top: start + row * (height + GAP),
      width,
      height,
    };
  });
  return { boxes, height: start + used };
}

/** The small ones beside the large one, in as many columns as they need. */
function sideways(count: number, focus: number, { width, height }: Space): Layout {
  const others = count - 1;
  const small = SIDE_WIDTH / RATIO;
  const inColumn = Math.max(1, Math.floor((height + GAP) / (small + GAP)));
  const columns = Math.ceil(others / inColumn);
  const side = columns * (SIDE_WIDTH + GAP);
  const stageWidth = Math.min(width - side, height * RATIO);
  const left = (width - stageWidth - side) / 2;
  const boxes = Array.from({ length: others }, (_, index): Box => ({
    left: left + stageWidth + GAP + Math.floor(index / inColumn) * (SIDE_WIDTH + GAP),
    top: (index % inColumn) * (small + GAP),
    width: SIDE_WIDTH,
    height: small,
  }));
  const stage = { left, top: 0, width: stageWidth, height: stageWidth / RATIO };
  boxes.splice(focus, 0, stage);
  return { boxes, height: Math.max(...boxes.map((box) => box.top + box.height)) };
}

/** One tile as large as it gets and the others small: below it, or beside it where it is low. */
export function focused(count: number, focus: number, space: Space): Layout {
  const others = count - 1;
  if (others === 0) return grid(1, space);
  if (space.height < LOW && space.width > space.height * 1.6) return sideways(count, focus, space);
  const upright = space.height > space.width;
  const strip = upright
    ? (space.width - GAP) / 2 / RATIO
    : Math.min(STRIP_HEIGHT, space.height * 0.24);
  const stageWidth = Math.min(space.width, (space.height - strip - GAP) * RATIO);
  const stage: Box = {
    left: (space.width - stageWidth) / 2,
    top: 0,
    width: stageWidth,
    height: stageWidth / RATIO,
  };
  const small = strip * RATIO;
  const columns = Math.max(1, Math.floor((space.width + GAP + 1) / (small + GAP)));
  const rows = Math.ceil(others / columns);
  const top = stage.height + GAP;
  const boxes = Array.from({ length: others }, (_, index): Box => {
    const row = Math.floor(index / columns);
    const inRow = row === rows - 1 ? others - row * columns : columns;
    const side = (space.width - inRow * small - GAP * (inRow - 1)) / 2;
    return {
      left: side + (index % columns) * (small + GAP),
      top: top + row * (strip + GAP),
      width: small,
      height: strip,
    };
  });
  boxes.splice(focus, 0, stage);
  const height = top + rows * (strip + GAP) - GAP;
  // Spare room goes above and below, not all of it below.
  const spare = Math.max(0, (space.height - height) / 2);
  return { boxes: boxes.map((box) => ({ ...box, top: box.top + spare })), height: height + spare };
}
