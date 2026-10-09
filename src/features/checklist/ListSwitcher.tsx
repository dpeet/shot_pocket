// Bottom-anchored segmented control "All · A · B · C · X" with each list's done/total. Hide done lives on the Event screen.
import type { ReactElement } from 'react';
import type { EventView } from '../../domain/eventDoc';
import { Segmented } from '../../ui/Segmented';
import { switcherSegments } from './checklistActions';

export function ListSwitcher(props: {
  event: EventView;
  /** `ALL_LISTS` or a list id. */
  selected: string;
  onSelect(key: string): void;
}): ReactElement {
  const segments = switcherSegments(props.event, props.selected);
  const options = segments.map((segment) => {
    const isAll = segment.label === 'All';
    return {
      value: segment.key,
      label: segment.label,
      count: String(segment.count),
      testID: isAll ? 'switcher-all' : `switcher-${segment.key}`,
      accessibilityLabel: `${isAll ? 'All lists overview' : `List ${segment.label}`}, ${segment.count} done`,
    };
  });
  const selected = segments.find((segment) => segment.selected)?.key ?? props.selected;
  return <Segmented tall options={options} value={selected} onChange={props.onSelect} accessibilityLabel="Switch list" />;
}
