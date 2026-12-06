use short_fibonacci::{create_buffer, create_empty, fibonacci};

#[test]
fn empty() {
    assert_eq!(create_empty(), Vec::<u8>::new());
}

#[test]
fn buffer() {
    for count in 0..10 {
        let zeroized = create_buffer(count);
        assert_eq!(zeroized.len(), count);
        assert!(zeroized.iter().all(|&value| value == 0));
    }
}

#[test]
fn fibonacci_has_the_first_five_terms() {
    let sequence = fibonacci();
    assert_eq!(sequence.get(..2), Some([1, 1].as_slice()));
    assert_eq!(sequence.len(), 5);
    for window in sequence.windows(3) {
        assert!(
            matches!(window, &[first, second, third] if first.checked_add(second) == Some(third)),
            "{window:?} must hold two terms and their sum"
        );
    }
}
