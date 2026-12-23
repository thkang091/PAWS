require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name = 'PawsPose'
  s.version = package['version']
  s.summary = package['description']
  s.description = package['description']
  s.license = { :type => 'Proprietary' }
  s.author = 'PAWS'
  s.homepage = 'https://expo.dev'
  s.platforms = { :ios => '16.4' }
  # Local Expo autolinking supplies the pod path; match Expo's local-module template.
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'Vision', 'CoreImage', 'UIKit'
  s.source_files = '**/*.{h,m,swift}'
  # An opaque bundle keeps CocoaPods and Xcode from compiling the model; the app does it once on device.
  s.resources = 'Resources/PawsMatOutline.bundle'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
