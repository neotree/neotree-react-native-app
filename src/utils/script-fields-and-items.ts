type Option = { 
    itemId: string;
    value: string; 
    label: string; 
    enterValueManually?: boolean;
    enterValueManuallyLabel?: string;
    min?: number;
    max?: number;
    exclusive?: boolean;
    exclusiveGroup?: string;
    forbidWith?: string[];
    option?: { 
        label: string; 
        key: string;
    },
};

export function parseFieldValues({
    values,
    options = [],
}: {
    values: string;
    options?: {
        optionKey: string;
        optionLabel: string;
    }[];
}) {
    let opts: Option[] = (values || '').split('\n')
        .map((v = '') => v.trim())
        .filter((v: any) => v)
        .map((v: any, i) => {
            v = v.split(',');
            const option = options.find((o: any) => `${o.key}` === `${v[0]}`);
            return { 
                itemId: `${i}`,
                value: v[0], 
                label: v[1], 
                option: !option ? undefined : {
                    key: option.optionKey,
                    label: option.optionLabel,
                },
            };
        });

    opts = opts.filter((o, i) => i === opts.map(o => o.value).indexOf(o.value));

    return opts;
}

export function parseFieldItems({ items = [], }: {
    items: {
        itemId: string;
        label: string;
        value: string;
        enterValueManually?: boolean;
        min?: number;
        max?: number;
        exclusive?: boolean;
        exclusiveGroup?: string;
        forbidWith?: string[];
        label2?: string;
    }[];
}): Option[] {
    return items.map(({ label2, ...item }) => {
        return {
            ...item,
            min: item.min ? Number(item.min) : undefined,
            max: item.max ? Number(item.max) : undefined,
            option: !label2 ? undefined : {
                key: '',
                label: label2,
            },
        };
    });
}

export function validateCustomFieldInput(value = '', opts?: {
    required?: boolean;
    min?: number;
    max?: number;
}) {
    const errs: string[] = [];
    const min = opts?.min ? Number(opts.min) : undefined;
    const max = opts?.max ? Number(opts.max) : undefined;

    if (value) {
        if (min && (value.length < min)) {
            errs.push('Value too short. Minimum characters: ' + min);
        } else if (max && (value.length > max)) {
            errs.push('Value too long. Maximum characters: ' + max);
        }
    } else if (opts?.required) {
        errs.push('This field is required');
    }
    return errs.length ? errs : undefined;
}
