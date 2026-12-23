#!/usr/bin/env python3
"""Export EdgeTAM (Apache 2.0) as one Core ML model: camera image + box -> outline mask.

    python export_edgetam_box.py --edgetam <EdgeTAM checkout> --output <dir>

Tested with torch 2.7.1 and coremltools 9. The checkpoint ships in the EdgeTAM repository.
Input image: 1024x1024 RGB, the whole upright frame stretched to a square, as SAM 2 does.
Input box: [[x0, y0], [x1, y1]] in those 1024-pixel coordinates.
"""
import argparse
import os
import sys

import numpy as np
import torch

SIZE = 1024
MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]


def load(repo):
    sys.path.insert(0, repo)
    import timm
    create = timm.create_model
    # edgetam.pt holds every backbone weight and its loader fails on missing keys.
    offline = lambda *a, **k: create(*a, **{**k, "pretrained": False})
    timm.create_model = offline
    import sam2.modeling.backbones.timm as backbone
    backbone.create_model = offline
    from sam2.build_sam import build_sam2
    return build_sam2("configs/edgetam.yaml", os.path.join(repo, "checkpoints/edgetam.pt"), device="cpu").eval()


class BoxOutline(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model
        self.register_buffer("mean", torch.tensor(MEAN).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor(STD).view(1, 3, 1, 1))
        self.register_buffer("labels", torch.tensor([[2, 3]], dtype=torch.int32))
        self.register_buffer("dense_pe", model.sam_prompt_encoder.get_dense_pe().detach().clone())

    def forward(self, image, box):
        # Core ML hands over 0...1 RGB; the model expects ImageNet normalisation.
        fpn = self.model.forward_image((image - self.mean) / self.std)["backbone_fpn"]
        features = fpn[2]
        if self.model.directly_add_no_mem_embed:
            features = features + self.model.no_mem_embed.view(1, -1, 1, 1)
        sparse, dense = self.model.sam_prompt_encoder(points=(box, self.labels), boxes=None, masks=None)
        masks, scores, _, _ = self.model.sam_mask_decoder(
            image_embeddings=features, image_pe=self.dense_pe, sparse_prompt_embeddings=sparse,
            dense_prompt_embeddings=dense, multimask_output=False, repeat_image=False,
            high_res_features=[fpn[0], fpn[1]])
        return masks[:, 0], scores[:, 0]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--edgetam", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    import coremltools as ct

    wrapper = BoxOutline(load(args.edgetam)).eval()
    image = torch.rand(1, 3, SIZE, SIZE)
    box = torch.tensor([[[250.0, 300.0], [700.0, 800.0]]])
    with torch.no_grad():
        traced = torch.jit.trace(wrapper, (image, box), check_trace=False)
    model = ct.convert(
        traced,
        inputs=[ct.ImageType(name="image", shape=(1, 3, SIZE, SIZE), scale=1 / 255.0, color_layout=ct.colorlayout.RGB),
                ct.TensorType(name="box", shape=(1, 2, 2), dtype=np.float32)],
        outputs=[ct.TensorType(name="mask", dtype=np.float32), ct.TensorType(name="score", dtype=np.float32)],
        minimum_deployment_target=ct.target.iOS16, compute_precision=ct.precision.FLOAT16, convert_to="mlprogram")
    model.author = "EdgeTAM contributors (Meta Reality Labs, NTU S-Lab); exported for PAWS"
    model.license = "Apache-2.0"
    model.short_description = "Outline of the object inside a box"
    model.save(os.path.join(args.output, "PawsMatOutline.mlpackage"))


if __name__ == "__main__":
    main()
