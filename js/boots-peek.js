const TUCKED_KEY = 'bootleg-boots-tucked';
const SWIPE_DISTANCE = 26;

export function swipeDirection(start, end) {
    const dx = end.clientX - start.clientX;
    const dy = end.clientY - start.clientY;

    if (Math.abs(dy) < SWIPE_DISTANCE || Math.abs(dy) <= Math.abs(dx) * 1.25) {
        return null;
    }
    return dy < 0 ? 'up' : 'down';
}

export function installBootsPeek({ shell, onToggle, onTuck, onReveal }) {
    const launcher = shell.querySelector('.boots-launcher');
    const toggle = shell.querySelector('.boots-toggle');
    const tuck = shell.querySelector('.boots-tuck');
    const peek = shell.querySelector('.boots-peek');
    let pointer = null;
    let lastSwipe = -Infinity;

    function setTucked(tucked, interact = false) {
        const moveFocus = interact && shell.contains(document.activeElement);

        if (tucked && interact) onTuck();

        launcher.hidden = tucked;
        peek.hidden = !tucked;
        shell.classList.toggle('is-tucked', tucked);

        if (!interact) return;

        try {
            localStorage.setItem(TUCKED_KEY, tucked ? '1' : '0');
        } catch {
            // The widget still works on the current page with storage disabled.
        }

        if (!tucked) onReveal();
        if (moveFocus) (tucked ? peek : toggle).focus();
    }

    function isSwipeClick(event) {
        // A touch gesture can be followed by a synthetic click, even though
        // we've already changed launchers. Keyboard clicks have detail 0.
        return event.detail > 0 && performance.now() - lastSwipe < 350;
    }

    function watchSwipe(button) {
        button.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.button !== 0) return;

            // An actual second gesture is not the synthetic click left by
            // the first swipe, even when the user taps again very quickly.
            lastSwipe = -Infinity;
            pointer = {
                id: event.pointerId,
                clientX: event.clientX,
                clientY: event.clientY
            };
            // Touch and pen already capture on the touched child. Capturing
            // on its parent instead can prevent the browser's normal tap.
            if (event.pointerType === 'mouse') button.setPointerCapture(event.pointerId);
        });

        button.addEventListener('pointerup', event => {
            if (pointer?.id !== event.pointerId) return;

            const direction = swipeDirection(pointer, event);
            const distance = Math.hypot(
                event.clientX - pointer.clientX,
                event.clientY - pointer.clientY
            );
            pointer = null;

            if (direction) {
                // A flick in the wrong direction should not open the chat either.
                lastSwipe = performance.now();
                if (button === toggle && direction === 'down') setTucked(true, true);
                if (button === peek && direction === 'up') setTucked(false, true);
            } else if (event.pointerType === 'touch' && distance <= 10) {
                // Touch taps can arrive before the browser is prepared to
                // synthesize another click after a reveal gesture.
                lastSwipe = performance.now();
                if (button === peek) setTucked(false, true);
                else onToggle();
            }
        });

        button.addEventListener('pointercancel', () => {
            pointer = null;
        });
    }

    watchSwipe(toggle);
    watchSwipe(peek);
    tuck.addEventListener('click', () => setTucked(true, true));
    peek.addEventListener('click', event => {
        if (!isSwipeClick(event)) setTucked(false, true);
    });

    let savedTucked = false;
    try {
        savedTucked = localStorage.getItem(TUCKED_KEY) === '1';
    } catch {
        // Storage is an enhancement, not a prerequisite for the control.
    }
    setTucked(savedTucked);

    return { isSwipeClick };
}
