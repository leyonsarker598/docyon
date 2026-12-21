import { ImageToPdfApp } from "@/components/ImageToPdfApp";
import packageJson from "../../package.json";

export default function HomePage() {
  return <ImageToPdfApp appVersion={packageJson.version} />;
}
