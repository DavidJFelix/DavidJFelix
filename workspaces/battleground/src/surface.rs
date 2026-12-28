use battleground_tree::drawing::{Drawing, DrawnBlock};
use battleground_tree::material::Material;
use battleground_tree::tree::{OCTANTS, block_size};
use bevy::asset::RenderAssetUsages;
use bevy::math::{BVec3, DVec3, Vec3};
use bevy::mesh::{Mesh, PrimitiveTopology};

pub fn surface_mesh(drawing: &Drawing, material: Material) -> Option<Mesh> {
    let corners: Vec<Vec3> = drawing
        .triangles
        .iter()
        .filter(|triangle| triangle.material == material)
        .flat_map(|triangle| triangle.corners)
        .map(|corner| DVec3::from_array(corner).as_vec3())
        .collect();
    mesh(PrimitiveTopology::TriangleList, corners).map(Mesh::with_computed_flat_normals)
}

pub fn outline_mesh(blocks: &[DrawnBlock]) -> Option<Mesh> {
    let ends = blocks.iter().flat_map(block_edges).collect();
    mesh(PrimitiveTopology::LineList, ends)
}

fn mesh(topology: PrimitiveTopology, places: Vec<Vec3>) -> Option<Mesh> {
    if places.is_empty() {
        return None;
    }
    Some(
        Mesh::new(topology, RenderAssetUsages::RENDER_WORLD)
            .with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, places),
    )
}

// Without a gap, the block hides parts of its outline.
const OUTLINE_GAP_METERS: f64 = 0.005;

fn block_edges(block: &DrawnBlock) -> impl Iterator<Item = Vec3> {
    let size = block_size(block.level);
    let low = DVec3::from_array(block.low.map(|start| start - OUTLINE_GAP_METERS));
    let high = DVec3::from_array(block.low.map(|start| start + size + OUTLINE_GAP_METERS));
    let corner = move |side: [bool; 3]| DVec3::select(BVec3::from(side), high, low).as_vec3();
    OCTANTS.into_iter().flat_map(move |side| {
        let [x, y, z] = side;
        [(x, [true, y, z]), (y, [x, true, z]), (z, [x, y, true])]
            .into_iter()
            .filter(|&(is_high, _)| !is_high)
            .flat_map(move |(_, end)| [corner(side), corner(end)])
    })
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use battleground_tree::drawing::DrawnBlock;

    use super::block_edges;

    #[test]
    fn a_block_has_12_different_edges_of_its_own_size() {
        let block = DrawnBlock {
            low: [1.0, 2.0, 3.0],
            level: -1,
        };
        let ends: Vec<_> = block_edges(&block).collect();
        let (edges, _) = ends.as_chunks::<2>();
        let different: BTreeSet<_> = edges
            .iter()
            .map(|edge| edge.map(|end| end.to_array().map(f32::to_bits)))
            .collect();
        assert_eq!(different.len(), 12, "different edges");
        let has_block_size = edges
            .iter()
            .all(|&[from, to]| (from.distance(to) - 0.51).abs() < 1e-6);
        assert!(
            has_block_size,
            "50 cm at level -1, and the gap at both ends"
        );
    }
}
