import { PawsPoseModule } from "../../../modules/paws-pose";
import { createAppleVisionDogPoseProvider } from "./provider";

/** Runtime binding only. The domain modules do not import Expo or React Native. */
export const nativeDogPoseProvider = createAppleVisionDogPoseProvider(PawsPoseModule);
