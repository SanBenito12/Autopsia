import { driver, type DriveStep, type Side } from 'driver.js';
import 'driver.js/dist/driver.css';
import { readPreference, savePreference } from '../platform/preferences';
import type { Key, T } from './i18n';

/** La interfaz de la 0.9 es otra: quien vio el recorrido anterior puede ver este una vez. */
const SEEN_KEY = 'tour-seen-v2';

export const tourSeen = (): boolean => readPreference(SEEN_KEY) === '1';
const markSeen = (): void => savePreference(SEEN_KEY, '1');

type Stop = [selector: string, title: Key, body: Key, side?: Side];

const PROJECT_STOPS: Stop[] = [
  ['verdict', 'tourVerdictTitle', 'tourVerdictBody'],
  ['checks', 'tourChecksTitle', 'tourChecksBody'],
  ['tab-findings', 'tourFindingsTitle', 'tourFindingsBody'],
  ['tab-publish', 'tourPublishTitle', 'tourPublishBody'],
  ['settings', 'tourSettingsTitle', 'tourSettingsBody', 'left'],
];
const START_STOPS: Stop[] = [
  ['dropzone', 'tourStartTitle', 'tourStartBody'],
  ['projects', 'tourProjectsTitle', 'tourProjectsBody', 'right'],
  ['lang', 'tourLangTitle', 'tourLangBody', 'right'],
];

/** Recorrido guiado. Los pasos cuyo elemento no está a la vista se omiten. */
export function startTour(t: T, hasProject: boolean): void {
  const steps = (hasProject ? PROJECT_STOPS : START_STOPS)
    .map(([name, title, description, side = 'bottom']): DriveStep => ({
      element: `[data-tour="${name}"]`, popover: { title: t(title), description: t(description), side, align: 'start' },
    }))
    .filter(({ element }) => document.querySelector(element as string));
  if (steps.length === 0) return;

  const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches;
  driver({
    steps,
    showProgress: true,
    progressText: t('tourProgress'),
    nextBtnText: t('tourNext'),
    prevBtnText: t('tourPrev'),
    doneBtnText: t('tourDone'),
    popoverClass: 'autopsia-tour',
    stagePadding: 6,
    stageRadius: 6,
    overlayOpacity: 0.55,
    animate: !isStill,
    smoothScroll: !isStill,
    onDestroyed: markSeen,
  }).drive();
}
