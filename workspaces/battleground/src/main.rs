mod player;

use bevy::prelude::{
    App, AppExit, ButtonInput, Camera2d, Color, Commands, Component, DefaultPlugins, KeyCode,
    PluginGroup, Query, Reflect, Res, Sprite, Startup, Time, Transform, Update, Vec2, Window,
    WindowPlugin, With, default,
};
use player::{ARENA_HALF_SIZE, MoveParams, next_position};

const PLAYER_SIZE: f32 = 32.0;

#[derive(Clone, Component, Copy, Debug, Default, Reflect)]
struct Player;

fn main() -> AppExit {
    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "Battleground".into(),
                // Only the web build reads this flag.
                fit_canvas_to_parent: true,
                ..default()
            }),
            ..default()
        }))
        .register_type::<Player>()
        .add_systems(Startup, setup)
        .add_systems(Update, move_player)
        .run()
}

fn setup(mut commands: Commands<'_, '_>) {
    commands.spawn(Camera2d);
    commands.spawn((
        Sprite::from_color(
            Color::srgb(0.15, 0.17, 0.2),
            Vec2::splat(ARENA_HALF_SIZE.mul_add(2.0, PLAYER_SIZE)),
        ),
        Transform::from_xyz(0.0, 0.0, -1.0),
    ));
    commands.spawn((
        Player,
        Sprite::from_color(Color::srgb(0.95, 0.45, 0.2), Vec2::splat(PLAYER_SIZE)),
        Transform::default(),
    ));
}

// -1, 0, or 1 on one axis, from the keys held down.
fn axis(keys: &ButtonInput<KeyCode>, negative: [KeyCode; 2], positive: [KeyCode; 2]) -> f32 {
    let pressed = |codes: [KeyCode; 2]| f32::from(u8::from(keys.any_pressed(codes)));
    pressed(positive) - pressed(negative)
}

fn move_player(
    keys: Res<'_, ButtonInput<KeyCode>>,
    time: Res<'_, Time>,
    mut players: Query<'_, '_, &mut Transform, With<Player>>,
) {
    let keys = keys.into_inner();
    let delta_seconds = time.into_inner().delta_secs();
    let direction = Vec2::new(
        axis(
            keys,
            [KeyCode::KeyA, KeyCode::ArrowLeft],
            [KeyCode::KeyD, KeyCode::ArrowRight],
        ),
        axis(
            keys,
            [KeyCode::KeyS, KeyCode::ArrowDown],
            [KeyCode::KeyW, KeyCode::ArrowUp],
        ),
    );
    for mut transform in &mut players {
        let position = next_position(&MoveParams {
            position: transform.translation.truncate(),
            direction,
            delta_seconds,
        });
        transform.translation = position.extend(transform.translation.z);
    }
}
