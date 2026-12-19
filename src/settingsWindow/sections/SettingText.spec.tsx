import { fireEvent, render, screen } from '@testing-library/react';

import { SettingText } from './SettingText';

describe('SettingText', () => {
  it('shows what the user types before the saved value comes back, and the saved value after that', () => {
    const onChange = jest.fn();
    // The saved value stays old: the main process has not answered yet.
    const { rerender } = render(
      <SettingText value='Write short.' onChange={onChange} />
    );
    const field = screen.getByRole('textbox');

    fireEvent.change(field, { target: { value: 'Write very short.' } });
    expect(onChange).toHaveBeenCalledWith('Write very short.');
    expect(field).toHaveValue('Write very short.');

    fireEvent.blur(field);
    rerender(<SettingText value='Restored.' onChange={onChange} />);
    expect(field).toHaveValue('Restored.');
  });
});
