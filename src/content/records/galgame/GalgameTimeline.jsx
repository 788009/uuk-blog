import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./timeline.css";

const DAY = 86_400_000;
const ROW_HEIGHT = 38;
const BAR_TOP_OFFSET = 5;
const BAR_HEIGHT = 28;
const BAR_CHROME_X = 16; // padding 7 * 2 + border 1 * 2
const EXT_TOP_GAP = 5;
const EXT_BOTTOM_GAP = 5;
const EXT_LABEL_HEIGHT = 20;
const EXT_LANE_GAP = 4;
const EXT_LANE_HEIGHT = EXT_LABEL_HEIGHT + EXT_LANE_GAP;
const EXT_HORIZONTAL_GAP = 0;
const EXT_STEM_WIDTH = 2;
const EXT_CHROME_X = 15; // padding 6 * 2 + border-left 2 + border-right 1
const TABLE_LABEL_WIDTH = 58;
const EXT_MERGE_MIN_OVERLAP = 2;
const SHOW_FULL_NAMES_DEFAULT = true;
const PALETTE = [
	"#d1495b",
	"#247ba0",
	"#2a9d6f",
	"#d97706",
	"#7c5cbf",
	"#c4458a",
	"#3b7a57",
];

function parseDate(value) {
	const [year, month, day] = value.split("-").map(Number);
	return Date.UTC(year, month - 1, day);
}

function formatDateLabel(value) {
	return value.split("-").map(Number).join(".");
}

function monthStart(timestamp) {
	const date = new Date(timestamp);
	return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

function addMonths(timestamp, amount) {
	const date = new Date(timestamp);
	return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1);
}

function positionInYear(timestamp, year, monthWidth) {
	const yearStart = Date.UTC(year, 0, 1);
	const yearEnd = Date.UTC(year + 1, 0, 1);
	if (timestamp <= yearStart) return 0;
	if (timestamp >= yearEnd) return 12 * monthWidth;
	const date = new Date(timestamp);
	const month = date.getUTCMonth();
	const start = Date.UTC(year, month, 1);
	const end = Date.UTC(year, month + 1, 1);
	return (month + (timestamp - start) / (end - start)) * monthWidth;
}

function getCanvasFont(element) {
	const style = getComputedStyle(element);
	return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

function createTextMeasurer(font, fallbackFontSize) {
	const cache = new Map();
	const canvas =
		typeof document !== "undefined" ? document.createElement("canvas") : null;
	const ctx = canvas?.getContext("2d") ?? null;
	if (ctx && font) ctx.font = font;

	return (text) => {
		if (cache.has(text)) return cache.get(text);
		let measured;
		if (ctx && font) {
			measured = ctx.measureText(text).width;
		} else {
			measured = 0;
			for (const char of text) {
				measured +=
					char.codePointAt(0) > 0x2e7f
						? fallbackFontSize
						: fallbackFontSize * 0.58;
			}
		}
		cache.set(text, measured);
		return measured;
	};
}

function layoutTrackItems(
	trackItems,
	{ minLeft, maxRight, measureMain, measureExt, showFullNames },
) {
	if (!showFullNames || !trackItems.length) {
		return {
			entries: trackItems.map((entry) => ({ ...entry, ext: null })),
			extBandHeight: 0,
			rowHeight: ROW_HEIGHT,
		};
	}

	const overflowList = [];
	for (const entry of trackItems) {
		const mainTextWidth = measureMain(entry.item.name);
		const availableWidth = Math.max(entry.barWidth - BAR_CHROME_X, 0);
		if (mainTextWidth + 3 <= availableWidth) continue;

		const labelWidth = measureExt(entry.item.name);
		let labelLeft = entry.barLeft;
		if (entry.barLeft + labelWidth > maxRight) {
			labelLeft = Math.max(minLeft, maxRight - labelWidth);
		}
		const labelRight = labelLeft + labelWidth;
		const stemX = Math.min(
			Math.max(entry.barLeft, labelLeft),
			labelRight - EXT_STEM_WIDTH,
		);

		overflowList.push({
			key: entry.key,
			workKey: `${entry.item.id}|${entry.item.name}`,
			barLeft: entry.barLeft,
			labelLeft,
			labelRight,
			labelWidth,
			stemX,
			hasOffsetStem: stemX > labelLeft,
			lane: 0,
			followers: [],
			stemXs: [stemX],
		});
	}

	if (!overflowList.length) {
		return {
			entries: trackItems.map((entry) => ({ ...entry, ext: null })),
			extBandHeight: 0,
			rowHeight: ROW_HEIGHT,
		};
	}

	// 同作品且扩展区域水平重叠的时间段，共用最早时间段的标签
	const anchorsByWork = new Map();
	const mergedOverflowList = [];
	const sortedByLeft = [...overflowList].sort(
		(a, b) => a.barLeft - b.barLeft || a.labelLeft - b.labelLeft,
	);

	for (const candidate of sortedByLeft) {
		let anchors = anchorsByWork.get(candidate.workKey);
		if (!anchors) {
			anchors = [];
			anchorsByWork.set(candidate.workKey, anchors);
		}

		const anchor = anchors.find(
			(kept) =>
				candidate.labelLeft < kept.labelRight &&
				candidate.labelRight > kept.labelLeft &&
				candidate.barLeft >= kept.labelLeft &&
				kept.labelRight - candidate.barLeft >= EXT_MERGE_MIN_OVERLAP,
		);

		if (anchor) {
			const hasStem =
				candidate.barLeft >= anchor.labelLeft &&
				candidate.barLeft < anchor.labelRight;
			const stemX = hasStem
				? Math.min(candidate.barLeft, anchor.labelRight - EXT_STEM_WIDTH)
				: 0;
			anchor.followers.push({
				key: candidate.key,
				hasStem,
				stemX,
			});
			if (hasStem) anchor.stemXs.push(stemX);
		} else {
			anchors.push(candidate);
			mergedOverflowList.push(candidate);
		}
	}

	// 从右向左分配扩展层，减少左侧垂直连接线穿过右侧标签的情况
	mergedOverflowList.sort(
		(a, b) =>
			b.stemX - a.stemX ||
			b.labelLeft - a.labelLeft ||
			a.labelWidth - b.labelWidth,
	);

	const placed = [];
	let maxLane = -1;
	for (const candidate of mergedOverflowList) {
		let lane = 0;
		while (true) {
			const hasConflict = placed.some((other) => {
				if (other.lane === lane) {
					return (
						candidate.labelLeft < other.labelRight + EXT_HORIZONTAL_GAP &&
						candidate.labelRight + EXT_HORIZONTAL_GAP > other.labelLeft
					);
				}
				if (other.lane > lane) {
					return other.stemXs.some(
						(stemX) =>
							candidate.labelLeft <
								stemX + EXT_STEM_WIDTH + EXT_HORIZONTAL_GAP &&
							candidate.labelRight + EXT_HORIZONTAL_GAP > stemX,
					);
				}
				return false;
			});
			if (!hasConflict) break;
			lane += 1;
		}
		candidate.lane = lane;
		placed.push(candidate);
		if (lane > maxLane) maxLane = lane;
	}

	const extMap = new Map();
	for (const anchor of placed) {
		const labelTopOffset =
			ROW_HEIGHT + EXT_TOP_GAP + anchor.lane * EXT_LANE_HEIGHT;
		const memberKeys = [
			anchor.key,
			...anchor.followers.map((follower) => follower.key),
		];
		extMap.set(anchor.key, {
			isLabelOwner: true,
			memberKeys,
			labelLeft: anchor.labelLeft,
			labelTopOffset,
			hasStem: true,
			stemX: anchor.stemX,
			hasOffsetStem: anchor.hasOffsetStem,
		});
		for (const follower of anchor.followers) {
			extMap.set(follower.key, {
				isLabelOwner: false,
				labelTopOffset,
				hasStem: follower.hasStem,
				stemX: follower.stemX,
			});
		}
	}

	const laneCount = maxLane + 1;
	const extBandHeight =
		EXT_TOP_GAP +
		(laneCount - 1) * EXT_LANE_HEIGHT +
		EXT_LABEL_HEIGHT +
		EXT_BOTTOM_GAP;

	return {
		entries: trackItems.map((entry) => ({
			...entry,
			ext: extMap.get(entry.key) ?? null,
		})),
		extBandHeight,
		rowHeight: ROW_HEIGHT + extBandHeight,
	};
}

function prepareYearRows(items) {
	const firstYear = new Date(items[0].start).getUTCFullYear();
	const lastYear = new Date(items.at(-1).end - 1).getUTCFullYear();
	const years = [];

	for (let year = firstYear; year <= lastYear; year += 1) {
		const yearStart = Date.UTC(year, 0, 1);
		const yearEnd = Date.UTC(year + 1, 0, 1);
		const segments = items
			.filter((item) => item.start < yearEnd && item.end > yearStart)
			.map((item) => ({
				...item,
				segmentStart: Math.max(item.start, yearStart),
				segmentEnd: Math.min(item.end, yearEnd),
			}));

		const groupsMap = new Map();
		for (const segment of segments) {
			const key = `${segment.id}|${segment.name}`;
			if (!groupsMap.has(key)) groupsMap.set(key, []);
			groupsMap.get(key).push(segment);
		}
		const groups = Array.from(groupsMap.values());
		const rows = [];

		for (const group of groups) {
			let rowIndex = 0;
			while (true) {
				if (!rows[rowIndex]) rows[rowIndex] = [];
				const overlap = group.some((seg) =>
					rows[rowIndex].some(
						(placed) =>
							!(
								seg.segmentEnd - DAY <= placed.segmentStart ||
								seg.segmentStart >= placed.segmentEnd - DAY
							),
					),
				);
				if (!overlap) {
					for (const seg of group) {
						seg.tableRow = rowIndex;
						rows[rowIndex].push(seg);
					}
					break;
				}
				rowIndex += 1;
			}
		}

		for (const row of rows) {
			for (let i = 0; i < row.length; i++) {
				for (let j = 0; j < row.length; j++) {
					if (i !== j && row[i].end - DAY === row[j].start) {
						row[i].connectedRight = true;
						row[j].connectedLeft = true;
					}
				}
			}
			for (const seg of row) {
				const adjStart = seg.start + (seg.connectedLeft ? DAY / 2 : 0);
				const adjEnd = seg.end - (seg.connectedRight ? DAY / 2 : 0);
				seg.renderSegmentStart = Math.max(adjStart, yearStart);
				seg.renderSegmentEnd = Math.min(adjEnd, yearEnd);
			}
		}

		years.push({ year, segments, rowCount: Math.max(1, rows.length) });
	}

	return years;
}

function prepareItems(data) {
	const now = new Date();
	const todayStr = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;

	const rawItems = data
		.map((item) => {
			const hasFinishDate = Boolean(item.finishDate);
			const finishDate = item.finishDate || todayStr;
			return {
				...item,
				finishDate,
				hasFinishDate,
				start: parseDate(item.startDate),
				end: parseDate(finishDate) + DAY,
			};
		})
		.sort((a, b) => a.start - b.start || a.end - b.end);

	const groupsMap = new Map();
	for (const item of rawItems) {
		const key = `${item.id}|${item.name}`;
		if (!groupsMap.has(key)) groupsMap.set(key, []);
		groupsMap.get(key).push(item);
	}
	const groups = Array.from(groupsMap.values());
	const rows = [];

	for (const group of groups) {
		let rowIndex = 0;
		while (true) {
			if (!rows[rowIndex]) rows[rowIndex] = [];
			const overlap = group.some((seg) =>
				rows[rowIndex].some(
					(placed) =>
						!(seg.end - DAY <= placed.start || seg.start >= placed.end - DAY),
				),
			);
			if (!overlap) {
				for (const seg of group) {
					seg.row = rowIndex;
					rows[rowIndex].push(seg);
				}
				break;
			}
			rowIndex += 1;
		}
	}

	for (const row of rows) {
		for (let i = 0; i < row.length; i++) {
			for (let j = 0; j < row.length; j++) {
				if (i !== j && row[i].end - DAY === row[j].start) {
					row[i].connectedRight = true;
					row[j].connectedLeft = true;
				}
			}
		}
	}

	const neighbours = groups.map(() => new Set());
	for (let i = 0; i < groups.length; i += 1) {
		for (let j = 0; j < i; j += 1) {
			const a = groups[i];
			const b = groups[j];
			const horizontal = a[0].row === b[0].row;
			let vertical = false;
			if (Math.abs(a[0].row - b[0].row) === 1) {
				vertical = a.some((segA) =>
					b.some((segB) => segA.start < segB.end && segB.start < segA.end),
				);
			}
			if (horizontal || vertical) {
				neighbours[i].add(j);
				neighbours[j].add(i);
			}
		}
	}

	const items = [];
	groups.forEach((group, index) => {
		const unavailable = new Set(
			[...neighbours[index]].map((other) => groups[other][0].color),
		);
		const color =
			PALETTE.find((c) => !unavailable.has(c)) ||
			PALETTE[index % PALETTE.length];
		for (const seg of group) {
			seg.color = color;
			items.push(seg);
		}
	});

	return {
		items: items.sort((a, b) => a.start - b.start || a.end - b.end),
		rowCount: rows.length,
	};
}

function TimelineEntry({
	entry,
	isActive,
	isLabelActive,
	onActivate,
	onDeactivate,
}) {
	const { key, item, barLeft, barWidth, rowTop, ext } = entry;
	const isCompact = barWidth <= BAR_CHROME_X;
	const isSubBorder = barWidth < 2;
	const barTop = rowTop + BAR_TOP_OFFSET;
	const stemTop = barTop + BAR_HEIGHT - 2;
	const labelTop = ext ? rowTop + ext.labelTopOffset : 0;
	const stemHeight = ext?.hasStem ? labelTop + 2 - stemTop : 0;
	const href = `#${encodeURIComponent(item.id)}`;
	const flattenBottomLeft =
		item.connectedLeft || (ext?.hasStem && ext.stemX === barLeft);

	return (
		<>
			{ext?.hasStem && (
				<span
					className={`galgame-timeline__ext-stem${isActive ? " is-active" : ""}`}
					aria-hidden="true"
					style={{
						left: ext.stemX,
						top: stemTop,
						height: stemHeight,
						backgroundColor: item.color,
					}}
				/>
			)}
			<a
				className={`no-styling galgame-timeline__item${isCompact ? " is-compact" : ""}${isActive ? " is-active" : ""}`}
				href={href}
				aria-label={isCompact ? item.name : undefined}
				style={{
					left: barLeft,
					width: barWidth,
					top: barTop,
					backgroundColor: item.color,
					borderInlineWidth: isSubBorder ? 0 : undefined,
					borderTopLeftRadius: item.connectedLeft ? 0 : undefined,
					borderBottomLeftRadius: flattenBottomLeft ? 0 : undefined,
					borderTopRightRadius: item.connectedRight ? 0 : undefined,
					borderBottomRightRadius: item.connectedRight ? 0 : undefined,
				}}
				onMouseEnter={() => onActivate(key, item)}
				onMouseLeave={onDeactivate}
				onFocus={() => onActivate(key, item)}
				onBlur={onDeactivate}
			>
				<span>{item.name}</span>
			</a>
			{ext?.isLabelOwner && (
				<a
					className={`no-styling galgame-timeline__ext-label${ext.hasOffsetStem ? " has-offset-stem" : ""}${isLabelActive ? " is-active" : ""}`}
					href={href}
					tabIndex={-1}
					style={{
						left: ext.labelLeft,
						top: labelTop,
						"--ext-color": item.color,
					}}
					onMouseEnter={() => onActivate(key, item)}
					onMouseLeave={onDeactivate}
				>
					{item.name}
				</a>
			)}
		</>
	);
}

export default function GalgameTimeline({ dataUrl }) {
	const viewportRef = useRef(null);
	const [monthWidth, setMonthWidth] = useState(120);
	const [data, setData] = useState(null);
	const [error, setError] = useState(false);

	useEffect(() => {
		const controller = new AbortController();
		fetch(dataUrl, { signal: controller.signal })
			.then((response) => {
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				return response.json();
			})
			.then(setData)
			.catch((requestError) => {
				if (requestError.name !== "AbortError") setError(true);
			});
		return () => controller.abort();
	}, [dataUrl]);

	if (error)
		return <p className="galgame-timeline__status">时间轴数据加载失败。</p>;
	if (!data?.length)
		return <p className="galgame-timeline__status">正在加载时间轴...</p>;

	return (
		<TimelineContent
			data={data}
			viewportRef={viewportRef}
			monthWidth={monthWidth}
			setMonthWidth={setMonthWidth}
		/>
	);
}

function TimelineContent({ data, viewportRef, monthWidth, setMonthWidth }) {
	const mainProbeRef = useRef(null);
	const extProbeRef = useRef(null);
	const [scaleInput, setScaleInput] = useState(String(monthWidth));
	const [layout, setLayout] = useState("table");
	const [showFullNames, setShowFullNames] = useState(SHOW_FULL_NAMES_DEFAULT);
	const [activeItem, setActiveItem] = useState(null);
	const [activeKey, setActiveKey] = useState(null);
	const [fontState, setFontState] = useState({ main: "", ext: "", version: 0 });
	const { items, rowCount } = useMemo(() => prepareItems(data), [data]);
	const yearRows = useMemo(() => prepareYearRows(items), [items]);
	const start = monthStart(items[0].start);
	const end = addMonths(monthStart(items.at(-1).end), 1);
	const totalDays = (end - start) / DAY;
	const averageMonthDays =
		totalDays / Math.round((end - start) / (DAY * 30.44));
	const pixelsPerDay = monthWidth / averageMonthDays;
	const width = totalDays * pixelsPerDay;
	const tableWidth = TABLE_LABEL_WIDTH + 12 * monthWidth;

	const [extWidths, setExtWidths] = useState(() => new Map());

	const measurers = useMemo(() => {
		const fallbackExt = createTextMeasurer(fontState.ext, 11.84);
		return {
			version: fontState.version,
			main: createTextMeasurer(fontState.main, 12.48),
			ext: (text) =>
				extWidths.has(text)
					? extWidths.get(text)
					: Math.ceil(fallbackExt(text)) + EXT_CHROME_X,
		};
	}, [fontState, extWidths]);

	const singleLayout = useMemo(() => {
		const grouped = Array.from({ length: rowCount }, () => []);
		for (const item of items) {
			const adjStart = item.start + (item.connectedLeft ? DAY / 2 : 0);
			const adjEnd = item.end - (item.connectedRight ? DAY / 2 : 0);
			const barLeft = ((adjStart - start) / DAY) * pixelsPerDay;
			const rawWidth = ((adjEnd - adjStart) / DAY) * pixelsPerDay;
			grouped[item.row].push({
				key: `${item.id}-${item.startDate}`,
				item,
				barLeft,
				barWidth: Math.min(Math.max(rawWidth, 2), Math.max(width - barLeft, 0)),
			});
		}

		let cursorTop = 0;
		const entries = [];
		const extBands = [];
		const expand = showFullNames && layout === "single";
		for (let r = 0; r < rowCount; r += 1) {
			const rowResult = layoutTrackItems(grouped[r], {
				minLeft: 0,
				maxRight: width,
				measureMain: measurers.main,
				measureExt: measurers.ext,
				showFullNames: expand,
			});
			for (const entry of rowResult.entries) {
				entries.push({ ...entry, rowTop: cursorTop });
			}
			if (rowResult.extBandHeight > 0) {
				extBands.push({
					key: `single-ext-${r}`,
					top: cursorTop + ROW_HEIGHT,
					height: rowResult.extBandHeight,
					hasRowBelow: r < rowCount - 1,
				});
			}
			cursorTop += rowResult.rowHeight;
		}
		return { entries, extBands, height: cursorTop };
	}, [
		items,
		rowCount,
		start,
		pixelsPerDay,
		width,
		measurers,
		showFullNames,
		layout,
	]);

	const tableLayout = useMemo(() => {
		const expand = showFullNames && layout === "table";
		return yearRows.map(({ year, segments, rowCount: tableRowCount }) => {
			const grouped = Array.from({ length: tableRowCount }, () => []);
			for (const item of segments) {
				const left = positionInYear(item.renderSegmentStart, year, monthWidth);
				const right = positionInYear(item.renderSegmentEnd, year, monthWidth);
				const barLeft = TABLE_LABEL_WIDTH + left;
				grouped[item.tableRow].push({
					key: `${item.id}-${year}-${item.startDate}`,
					item,
					barLeft,
					barWidth: Math.min(
						Math.max(right - left, 2),
						Math.max(tableWidth - barLeft, 0),
					),
				});
			}

			let cursorTop = 0;
			const entries = [];
			const extBands = [];
			for (let r = 0; r < tableRowCount; r += 1) {
				const rowResult = layoutTrackItems(grouped[r], {
					minLeft: TABLE_LABEL_WIDTH,
					maxRight: tableWidth,
					measureMain: measurers.main,
					measureExt: measurers.ext,
					showFullNames: expand,
				});
				for (const entry of rowResult.entries) {
					entries.push({ ...entry, rowTop: cursorTop });
				}
				if (rowResult.extBandHeight > 0) {
					extBands.push({
						key: `table-ext-${year}-${r}`,
						top: cursorTop + ROW_HEIGHT,
						height: rowResult.extBandHeight,
						hasRowBelow: r < tableRowCount - 1,
					});
				}
				cursorTop += rowResult.rowHeight;
			}
			return { year, entries, extBands, height: cursorTop };
		});
	}, [yearRows, monthWidth, tableWidth, measurers, showFullNames, layout]);

	const months = [];
	for (let cursor = start; cursor < end; cursor = addMonths(cursor, 1)) {
		const date = new Date(cursor);
		const next = addMonths(cursor, 1);
		months.push({
			key: cursor,
			label: `${date.getUTCFullYear()}.${date.getUTCMonth() + 1}`,
			left: ((cursor - start) / DAY) * pixelsPerDay,
			width: ((next - cursor) / DAY) * pixelsPerDay,
		});
	}

	useEffect(() => {
		setScaleInput(String(monthWidth));
	}, [monthWidth]);

	useLayoutEffect(() => {
		let active = true;

		function updateMeasurements(forceBump) {
			const mainProbe = mainProbeRef.current;
			const extProbe = extProbeRef.current;
			if (!mainProbe || !extProbe) return;

			const main = getCanvasFont(mainProbe);
			const ext = getCanvasFont(extProbe);
			setFontState((prev) => {
				if (!forceBump && prev.main === main && prev.ext === ext) return prev;
				return { main, ext, version: prev.version + 1 };
			});

			const nextWidths = new Map();
			for (const item of items) {
				if (nextWidths.has(item.name)) continue;
				extProbe.textContent = item.name;
				const measuredWidth = extProbe.getBoundingClientRect().width;
				if (measuredWidth > 0) nextWidths.set(item.name, measuredWidth);
			}
			extProbe.textContent = "";

			setExtWidths((prev) => {
				if (prev.size === nextWidths.size) {
					let same = true;
					for (const [name, width] of nextWidths) {
						if (prev.get(name) !== width) {
							same = false;
							break;
						}
					}
					if (same) return prev;
				}
				return nextWidths;
			});
		}

		updateMeasurements(false);
		if (document.fonts?.ready) {
			document.fonts.ready.then(() => {
				if (active) updateMeasurements(true);
			});
		}

		return () => {
			active = false;
		};
	}, [items]);

	function handleActivate(key, item) {
		setActiveKey(key);
		setActiveItem(item);
	}

	function handleDeactivate() {
		setActiveKey(null);
		setActiveItem(null);
	}

	function changeScale(nextWidth) {
		const viewport = viewportRef.current;
		if (!Number.isFinite(nextWidth) || nextWidth < 1) return;
		if (!viewport) return setMonthWidth(nextWidth);
		const currentWidth = layout === "single" ? width : tableWidth;
		const centerRatio =
			(viewport.scrollLeft + viewport.clientWidth / 2) / currentWidth;
		setMonthWidth(nextWidth);
		requestAnimationFrame(() => {
			const nextContentWidth =
				layout === "single"
					? totalDays * (nextWidth / averageMonthDays)
					: TABLE_LABEL_WIDTH + 12 * nextWidth;
			viewport.scrollLeft =
				centerRatio * nextContentWidth - viewport.clientWidth / 2;
		});
	}

	function changeScaleInput(event) {
		const value = event.target.value;
		setScaleInput(value);
		if (value !== "") changeScale(Number(value));
	}

	return (
		<section className="galgame-timeline" aria-label="Galgame 游玩时间轴">
			<span
				ref={mainProbeRef}
				className="galgame-timeline__font-probe galgame-timeline__font-probe--bar"
				aria-hidden="true"
			/>
			<span
				ref={extProbeRef}
				className="galgame-timeline__ext-label galgame-timeline__ext-probe"
				aria-hidden="true"
			/>
			<div className="galgame-timeline__toolbar">
				<div className="galgame-timeline__controls">
					<fieldset
						className="galgame-timeline__layout-switch"
						aria-label="时间轴排版"
					>
						<button
							type="button"
							className={layout === "table" ? "is-active" : ""}
							onClick={() => setLayout("table")}
						>
							表格
						</button>
						<button
							type="button"
							className={layout === "single" ? "is-active" : ""}
							onClick={() => setLayout("single")}
						>
							单行
						</button>
					</fieldset>
					<label className="galgame-timeline__toggle">
						<input
							type="checkbox"
							checked={showFullNames}
							onChange={(event) => setShowFullNames(event.target.checked)}
						/>
						<span
							className="galgame-timeline__toggle-track"
							aria-hidden="true"
						/>
						<span>显示完整名称</span>
					</label>
				</div>
				<label htmlFor="galgame-timeline-scale">时间轴尺度</label>
				{/* biome-ignore lint/correctness/useUniqueElementIds: reason */}
				<input
					id="galgame-timeline-scale"
					type="range"
					min="70"
					max="500"
					step="5"
					value={monthWidth}
					onChange={(event) => changeScale(Number(event.target.value))}
				/>
				<div className="galgame-timeline__scale-input">
					<input
						type="number"
						min="1"
						step="1"
						value={scaleInput}
						onChange={changeScaleInput}
						onBlur={() => setScaleInput(String(monthWidth))}
						aria-label="每月像素宽度"
					/>
					<span>px/月</span>
				</div>
				<div
					className={`galgame-timeline__detail${activeItem ? " is-visible" : ""}`}
					aria-live="polite"
				>
					{activeItem && (
						<>
							<span
								className="galgame-timeline__detail-color"
								style={{ backgroundColor: activeItem.color }}
							/>
							<strong>{activeItem.name}</strong>
							<span className="galgame-timeline__detail-date">
								{formatDateLabel(activeItem.startDate)}–
								{activeItem.hasFinishDate &&
									formatDateLabel(activeItem.finishDate)}
							</span>
						</>
					)}
				</div>
			</div>
			<div className="galgame-timeline__viewport" ref={viewportRef}>
				{layout === "single" ? (
					<div
						className="galgame-timeline__canvas"
						style={{ width, height: 45 + singleLayout.height }}
					>
						<div className="galgame-timeline__axis">
							{months.map((month) => (
								<div
									className="galgame-timeline__month"
									key={month.key}
									style={{ left: month.left, width: month.width }}
								>
									{month.label}
								</div>
							))}
						</div>
						<div
							className="galgame-timeline__rows"
							style={{ height: singleLayout.height }}
						>
							{singleLayout.extBands.map((band) => (
								<div
									className={`galgame-timeline__ext-band galgame-timeline__ext-band--single${band.hasRowBelow ? " has-row-below" : ""}`}
									key={band.key}
									style={{ top: band.top, height: band.height }}
									aria-hidden="true"
								/>
							))}
							{months.map((month) => (
								<span
									className="galgame-timeline__gridline"
									key={month.key}
									style={{ left: month.left }}
								/>
							))}
							{singleLayout.entries.map((entry) => (
								<TimelineEntry
									key={entry.key}
									entry={entry}
									isActive={activeKey === entry.key}
									isLabelActive={
										activeKey !== null &&
										Boolean(
											entry.ext?.isLabelOwner &&
												entry.ext.memberKeys.includes(activeKey),
										)
									}
									onActivate={handleActivate}
									onDeactivate={handleDeactivate}
								/>
							))}
						</div>
					</div>
				) : (
					<div
						className="galgame-timeline__table"
						style={{ width: tableWidth }}
					>
						<div className="galgame-timeline__table-head">
							<div className="galgame-timeline__year-head">年份</div>
							{Array.from({ length: 12 }, (_, month) => (
								<div
									className="galgame-timeline__table-month"
									// biome-ignore lint/suspicious/noArrayIndexKey: reason
									key={month}
									style={{
										left: TABLE_LABEL_WIDTH + month * monthWidth,
										width: monthWidth,
									}}
								>
									{month + 1} 月
								</div>
							))}
						</div>
						{tableLayout.map(({ year, entries, extBands, height }) => (
							<div
								className="galgame-timeline__year-row"
								key={year}
								style={{ height }}
							>
								<div className="galgame-timeline__year-label">{year}</div>
								{extBands.map((band) => (
									<div
										className={`galgame-timeline__ext-band${band.hasRowBelow ? " has-row-below" : ""}`}
										key={band.key}
										style={{ top: band.top, height: band.height }}
										aria-hidden="true"
									/>
								))}
								{Array.from({ length: 13 }, (_, month) => (
									<span
										className="galgame-timeline__table-gridline"
										// biome-ignore lint/suspicious/noArrayIndexKey: reason
										key={month}
										style={{ left: TABLE_LABEL_WIDTH + month * monthWidth }}
									/>
								))}
								{entries.map((entry) => (
									<TimelineEntry
										key={entry.key}
										entry={entry}
										isActive={activeKey === entry.key}
										isLabelActive={
											activeKey !== null &&
											Boolean(
												entry.ext?.isLabelOwner &&
													entry.ext.memberKeys.includes(activeKey),
											)
										}
										onActivate={handleActivate}
										onDeactivate={handleDeactivate}
									/>
								))}
							</div>
						))}
					</div>
				)}
			</div>
		</section>
	);
}
