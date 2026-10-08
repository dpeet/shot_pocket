import { createOpenRowController } from '../openRowController';

describe('openRowController', () => {
  it('opening a second row closes the first, so one drawer is open at a time', () => {
    const controller = createOpenRowController();
    const closeA = jest.fn();
    const closeB = jest.fn();
    controller.opened(closeA);
    controller.opened(closeB);
    expect(closeA).toHaveBeenCalledTimes(1);
    expect(closeB).not.toHaveBeenCalled();
  });

  it('re-announcing the same open row does not close it', () => {
    const controller = createOpenRowController();
    const close = jest.fn();
    controller.opened(close);
    controller.opened(close);
    expect(close).not.toHaveBeenCalled();
  });

  it('closeAll closes the open row once and then has nothing left to close', () => {
    const controller = createOpenRowController();
    const close = jest.fn();
    controller.opened(close);
    controller.closeAll();
    controller.closeAll();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('a row that closed itself is forgotten, so closeAll does not close it again', () => {
    const controller = createOpenRowController();
    const close = jest.fn();
    controller.opened(close);
    controller.closed(close);
    controller.closeAll();
    expect(close).not.toHaveBeenCalled();
  });

  it('a stale closed() from a row that is no longer the open one leaves the open row alone', () => {
    const controller = createOpenRowController();
    const closeA = jest.fn();
    const closeB = jest.fn();
    controller.opened(closeA);
    controller.opened(closeB);
    controller.closed(closeA);
    controller.closeAll();
    expect(closeB).toHaveBeenCalledTimes(1);
  });
});
