import {
  buildPlayIcon,
  getCellText,
  trackInteraction,
} from '../../scripts/utils/utils.js';
import {
  bindWarmUp,
  buildPlayerIframe,
  buildPoster,
  buildStatus,
  fetchVideoInfo,
  getVideoData,
  startPlayer,
} from '../../scripts/utils/video.js';

export {
  getAdobeVideoId,
  getVideoData,
  getVideoSource,
  getYoutubeId,
} from '../../scripts/utils/video.js';

const TRANSCRIPT_LABEL = 'View transcript';
const SVG_NS = 'http://www.w3.org/2000/svg';

let transcriptCount = 0;

/**
 * 10px right-pointing chevron for the transcript disclosure.
 *
 * @returns {HTMLSpanElement}
 */
function buildTranscriptChevron() {
  const wrap = document.createElement('span');
  wrap.className = 'video__transcript-icon';
  wrap.setAttribute('aria-hidden', 'true');

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 10 10');
  svg.setAttribute('width', '10');
  svg.setAttribute('height', '10');
  svg.setAttribute('focusable', 'false');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('fill', 'currentColor');
  path.setAttribute(
    'd',
    'M3.25 1.22a.75.75 0 0 1 1.06 0l3.47 3.47a.75.75 0 0 1 0 1.06L4.31 9.22a.75.75 0 1 1-1.06-1.06L6.19 5.22 3.25 2.28a.75.75 0 0 1 0-1.06z',
  );
  svg.append(path);
  wrap.append(svg);
  return wrap;
}

/**
 * Quiet “View transcript” disclosure from the authored Transcript cell.
 * Closed by default. Omits when the cell is empty.
 *
 * @param {Element} [cell] Transcript value cell
 * @returns {HTMLDetailsElement|null}
 */
function buildTranscript(cell) {
  if (!getCellText(cell)) return null;

  const details = document.createElement('details');
  details.className = 'video__transcript';
  transcriptCount += 1;
  details.id = `video-transcript-${transcriptCount}`;

  const summary = document.createElement('summary');
  summary.append(buildTranscriptChevron(), document.createTextNode(TRANSCRIPT_LABEL));

  const panel = document.createElement('div');
  panel.className = 'video__transcript-panel';
  panel.append(...cell.childNodes);

  details.append(summary, panel);
  return details;
}

/**
 * Replaces the poster with the provider's iframe (privacy-enhanced for
 * YouTube) and focuses it. Only the stage is replaced so a transcript
 * disclosure stays in the block.
 *
 * @param {Element} block The video block
 * @param {{ source: object, playLabel: string }} data
 */
function loadEmbed(block, { source, playLabel }) {
  const player = document.createElement('div');
  player.className = 'video__player';

  const iframe = buildPlayerIframe(source, playLabel);
  const transcript = block.querySelector('.video__transcript');
  if (transcript) iframe.setAttribute('aria-describedby', transcript.id);

  // Announce the load to screen readers.
  const status = block.querySelector('[role="status"]') || buildStatus();
  status.textContent = 'Video player loaded';

  // Swap the poster for the player, keeping the transcript in place.
  player.append(iframe);
  const stage = block.querySelector('.video__stage');
  if (stage) {
    stage.replaceChildren(player);
    if (!block.contains(status)) stage.after(status);
  } else {
    block.replaceChildren(player, status);
  }
  // Move focus into the player so keyboard users can control it.
  iframe.focus();
  startPlayer(iframe, source);
}

/**
 * Builds poster + play control markup and writes it into `block`.
 *
 * @param {object} data Authored video fields including optional transcript cell
 * @param {Element} block The video block
 */
function buildVideo(data, block) {
  const {
    source, posterMedia, hasCustomPlayLabel, transcriptCell,
  } = data;
  let { playLabel } = data;
  // Use authored poster if it exists; otherwise use the provider's thumbnail.
  const poster = posterMedia || buildPoster(source);

  // Poster button that loads the player on click.
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'video__poster';
  button.setAttribute('aria-label', playLabel);

  // Decorative poster image; the button label names the video.
  const media = document.createElement('span');
  media.className = 'video__media';
  media.setAttribute('aria-hidden', 'true');
  media.append(poster);
  button.append(media);

  const { icon } = buildPlayIcon();
  button.append(icon);

  // Track video play button click in analytics.
  button.addEventListener('click', () => {
    trackInteraction('video-play', window.location.href);
    loadEmbed(block, { source, playLabel });
  });
  bindWarmUp(button, source);

  // Write stage, live region, and optional transcript into the block.
  const stage = document.createElement('div');
  stage.className = 'video__stage';
  stage.append(button);

  const transcript = buildTranscript(transcriptCell);
  block.replaceChildren(stage, buildStatus());
  if (transcript) {
    button.setAttribute('aria-describedby', transcript.id);
    block.append(transcript);
  }

  // Fetch oEmbed data only when it's needed; when the label or poster
  // image size can be improved.
  const canUpgradePoster = source.provider === 'adobe' && !posterMedia;
  if (hasCustomPlayLabel && !canUpgradePoster) return;

  fetchVideoInfo(source).then(({ title, thumbnailUrl }) => {
    // Skip if the player already replaced the poster.
    if (!block.contains(button)) return;
    // Name the button with the video's real title.
    if (title && !hasCustomPlayLabel) {
      playLabel = `Play video: ${title}`;
      button.setAttribute('aria-label', playLabel);
    }
    // Swap the small Adobe poster for the hi-res thumbnail.
    const hiResPoster = canUpgradePoster && thumbnailUrl;
    if (hiResPoster) poster.src = hiResPoster;
  });
}

/**
 * Removes a video block and its wrapper once empty.
 *
 * @param {Element} block The video block element
 */
function removeBlock(block) {
  const wrapper = block.parentElement;
  block.remove();
  if (wrapper?.classList.contains('video-wrapper') && !wrapper.children.length) {
    wrapper.remove();
  }
}

/**
 * Removes an unusable video block and its empty wrapper.
 *
 * @param {Element} block The video block element
 * @param {string} [href] Authored URL, if any
 */
function discardBrokenBlock(block, href) {
  // eslint-disable-next-line no-console
  console.warn(`Video block: contains a broken video link${href ? ` (${href})` : ''}. Skipped rendering of the block.`);
  removeBlock(block);
}

/**
 * A video the hero plays in place keeps only its transcript here, under the
 * id the hero's play button already points to.
 *
 * @param {Element} block The video block, marked by the hero
 */
function buildPromotedVideo(block) {
  const transcript = buildTranscript(getVideoData(block).transcriptCell);
  if (!transcript) {
    removeBlock(block);
    return;
  }
  if (block.dataset.transcriptId) transcript.id = block.dataset.transcriptId;
  block.replaceChildren(transcript);
}

/**
 * Decorates a video block: a YouTube or Adobe Video Publishing Cloud
 * (video.tv.adobe.com) URL becomes a poster with a play control that swaps in
 * an embedded player on activation. An authored Transcript row becomes a
 * closed “View transcript” disclosure. Unusable URLs are not rendered.
 *
 * @param {Element} block The video block element
 */
export default function decorate(block) {
  if (block.querySelector('.video__poster, .video__player')) return;
  if (block.classList.contains('video--in-hero')) {
    buildPromotedVideo(block);
    return;
  }
  const data = getVideoData(block);
  if (!data.source || !data.videoId) {
    discardBrokenBlock(block, data.href);
    return;
  }
  buildVideo(data, block);
}
