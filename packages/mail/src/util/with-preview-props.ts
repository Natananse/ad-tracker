import { createElement, type FunctionComponent } from "react";

// The preview UI supplies PreviewProps. The export CLI renders with empty props.
export function withPreviewProps<Props extends object>(
	Template: FunctionComponent<Props> & { PreviewProps: Props },
) {
	function Preview(props: Partial<Props>) {
		return createElement(Template, { ...Template.PreviewProps, ...props });
	}

	Preview.PreviewProps = Template.PreviewProps;
	return Preview;
}
