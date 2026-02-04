import { type MaybePromise } from './types/MaybePromise.js';

export { createMulticastChannel, type MulticastChannel, type MulticastChannelIterator };

function createMulticastChannel<T>(): MulticastChannel<T> {
  let channelState = ChannelInternalState.ACTIVE;
  let channelErrorValue: unknown;
  let listTail: LinkedListNode<T> = {
    item: undefined as any,
    next: undefined,
  };

  let sharedWaiters: (() => void)[] = [];

  function wakeAllShared() {
    const waiters = sharedWaiters;
    sharedWaiters = [];
    for (const w of waiters) w();
  }

  return {
    get isClosed() {
      return channelState !== ChannelInternalState.ACTIVE;
    },

    put(value: T): void {
      if (channelState !== ChannelInternalState.ACTIVE) {
        return;
      }
      listTail.next = { item: value, next: undefined };
      listTail = listTail.next;
      wakeAllShared();
    },

    close(): void {
      channelState = ChannelInternalState.CLOSED;
      wakeAllShared();
    },

    error(errValue: unknown): void {
      channelState = ChannelInternalState.ERROR;
      channelErrorValue = errValue;
      wakeAllShared();
    },

    [Symbol.asyncIterator](): MulticastChannelIterator<T> {
      let ownWaiter: (() => void) | undefined;

      function wakeOwn() {
        if (ownWaiter) ownWaiter();
      }

      let listHead = listTail;
      let isIteratorClosed = false;

      return {
        [Symbol.asyncIterator]() {
          return this;
        },

        return() {
          isIteratorClosed = true;
          wakeOwn();
          return { done: true, value: undefined };
        },

        async next() {
          if (isIteratorClosed) {
            return { done: true, value: undefined };
          }

          if (listHead.next) {
            listHead = listHead.next;
            return { done: false, value: listHead.item };
          }

          if (channelState !== ChannelInternalState.ACTIVE) {
            isIteratorClosed = true;
            if (channelState === ChannelInternalState.CLOSED) {
              return { done: true, value: undefined };
            }
            throw channelErrorValue;
          }

          await new Promise<void>(resolve => {
            ownWaiter = resolve;
            sharedWaiters.push(resolve);
          });

          return this.next();
        },
      };
    },
  };
}

type MulticastChannel<T> = {
  put(value: T): void;
  close(): void;
  error(errValue: unknown): void;
  isClosed: boolean;
  [Symbol.asyncIterator](): MulticastChannelIterator<T>;
};

type MulticastChannelIterator<T> = {
  return: () => IteratorReturnResult<undefined>;
  next: () => MaybePromise<IteratorResult<T, undefined>>;
  [Symbol.asyncIterator](): MulticastChannelIterator<T>;
};

type LinkedListNode<T> = {
  item: T;
  next: LinkedListNode<T> | undefined;
};

enum ChannelInternalState {
  ACTIVE,
  CLOSED,
  ERROR,
}
