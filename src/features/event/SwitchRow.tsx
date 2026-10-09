import type { ReactElement } from 'react';
import { StyleSheet, Switch } from 'react-native';
import type { Tokens } from '../../ui/theme';
import { Row } from './Row';

/** The tab screens read `hideUsed` / `hideDone` from the same UiState, so flipping one here takes effect on that tab at once. */
export function SwitchRow(props: { label: string; testID: string; value: boolean; onChange(value: boolean): void; t: Tokens; last?: boolean }): ReactElement {
  const { t } = props;
  return (
    <Row label={props.label} t={t} last={props.last}>
      <Switch
        testID={props.testID}
        accessibilityLabel={props.label}
        value={props.value}
        onValueChange={props.onChange}
        trackColor={{ true: t.accent, false: t.line }}
        ios_backgroundColor={t.line}
        // RN's iOS Switch defaults to alignSelf flex-start, which overrides the row's alignItems.
        style={styles.switch}
      />
    </Row>
  );
}

const styles = StyleSheet.create({
  switch: { alignSelf: 'center' },
});
