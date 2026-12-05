use bevy::math::Vec2;

// In world units.
pub const ARENA_HALF_SIZE: f32 = 300.0;
pub const PLAYER_SPEED: f32 = 250.0;

pub struct MoveParams {
    pub position: Vec2,
    // Not normalized: `next_position` normalizes it, so a diagonal is not faster.
    pub direction: Vec2,
    pub delta_seconds: f32,
}

pub fn next_position(params: MoveParams) -> Vec2 {
    let step = params.direction.normalize_or_zero() * PLAYER_SPEED * params.delta_seconds;
    (params.position + step).clamp(Vec2::splat(-ARENA_HALF_SIZE), Vec2::splat(ARENA_HALF_SIZE))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_at_player_speed() {
        let position = next_position(MoveParams {
            position: Vec2::ZERO,
            direction: Vec2::X,
            delta_seconds: 0.5,
        });
        assert_eq!(position, Vec2::new(PLAYER_SPEED * 0.5, 0.0));
    }

    #[test]
    fn diagonal_is_not_faster() {
        let position = next_position(MoveParams {
            position: Vec2::ZERO,
            direction: Vec2::ONE,
            delta_seconds: 1.0,
        });
        assert!((position.length() - PLAYER_SPEED).abs() < 1e-3);
    }

    #[test]
    fn stays_inside_the_arena() {
        let position = next_position(MoveParams {
            position: Vec2::splat(ARENA_HALF_SIZE - 1.0),
            direction: Vec2::ONE,
            delta_seconds: 10.0,
        });
        assert_eq!(position, Vec2::splat(ARENA_HALF_SIZE));
    }

    #[test]
    fn no_input_stays_still() {
        let position = next_position(MoveParams {
            position: Vec2::new(10.0, -20.0),
            direction: Vec2::ZERO,
            delta_seconds: 1.0,
        });
        assert_eq!(position, Vec2::new(10.0, -20.0));
    }
}
